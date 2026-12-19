"""Host-owned conversation snapshots. Store only completed question/answer pairs."""

import asyncio
import hashlib
import json
import time
import uuid
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import replace

from ._contracts import Interrupt, Result, Usage
from ._turn import Turn, approval_ttl_ms, resume_decision
from ._utils import _deadline, _invoke, _wire


class _ThreadError(Exception):
    """An expected conversation outcome, distinct from errors raised by host callbacks."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


async def _cancel_record(journal, record):
    return await _invoke(journal.cancel, deepcopy(record), deepcopy({**record, "state": "cancelled"})) is True


def _fingerprint(record):
    # Persist a comparison key, never approval evidence, in conversation storage.
    data = json.dumps(record, sort_keys=True, allow_nan=False, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def budget_scope(budget):
    if budget is None:
        return None
    scope = getattr(budget, "scope", None)
    if not isinstance(scope, str) or not scope.strip():
        raise ValueError("A durable budget requires a nonempty budget.scope")
    return scope


def _matching_key(checkpoint, record):
    if record:
        key = _fingerprint({**record, "state": "pending"})
        if key in (checkpoint.get("pending"), checkpoint.get("next_pending")):
            return key
    return None


def _now_ms():
    return time.time_ns() // 1_000_000


class _RecoveryJournal:
    """Check the record actually consumed by the turn. Keep host writes atomic."""

    def __init__(self, journal, checkpoint, save, decision):
        self.restored_preview = None
        self._decision = decision
        self._journal = journal
        self._checkpoint = checkpoint
        self._save = save

    def __getattr__(self, name):
        return getattr(self._journal, name)

    def _select(self, key):
        # A decision belongs to this occurrence, even if an older quote returns.
        # Keep its ID stable only while the same pending record stays current.
        if self._checkpoint["pending"] != key:
            self._checkpoint.update(pending=key, interrupt_id=uuid.uuid4().hex)
        self._checkpoint.pop("next_pending", None)

    def _expired(self):
        deadline = self._checkpoint.get("expires_at")
        return type(deadline) is not int or _now_ms() >= deadline

    def check_deadline(self):
        if self._expired():
            raise _ThreadError("thread_conflict")

    def public_interrupt(self, record):
        self.check_deadline()
        preview = json.loads(Turn.public_preview(_wire(record["previewResult"])))
        return Interrupt(self._checkpoint["interrupt_id"], preview, self._checkpoint["expires_at"])

    async def claim(self, record):
        self.check_deadline()
        receipt = await _invoke(self._journal.claim, record)
        self.check_deadline()
        return receipt

    def approve(self, pending):
        # The scoped decision, loaded record and freshly recomputed preview
        # must agree. The host rechecks authority and expiry at atomic claim.
        if not self._decision or not self._decision[1] or _fingerprint(pending) != self._checkpoint["pending"]:
            return False
        return dict(approved=pending, authorized=True, valid=True, revision=pending["previewResult"]["revision"])

    async def load(self):
        saved = await _invoke(self._journal.load)
        if not self._checkpoint.get("pending") and (saved is None or not self._checkpoint.get("next_pending")):
            return saved
        key = _matching_key(self._checkpoint, saved)
        if key is None:
            raise _ThreadError("thread_conflict")
        if saved["state"] == "pending" and not self._decision:
            self.check_deadline()
            # Recover the displayed quote. Only an explicit decision requests a fresh quote.
            self.restored_preview = deepcopy(saved["previewResult"])
        if self._decision:
            state = saved["state"]
            if state == "cancelled":
                state = "declined"
            action = resume_decision(
                state, self._decision[1], key == self._checkpoint["pending"], self._expired(), False
            )
            if action == "expired":
                raise _ThreadError("thread_conflict")
            if action not in ("approve", "decline", "acknowledge"):
                raise _ThreadError("thread_conflict")
        self._select(key)
        return saved

    async def pending(self, record):
        # Pin the candidate before the first write or a replacement.
        # Until the journal commits, its previous state may also be absent.
        key = _fingerprint(record)
        if self.restored_preview is not None:
            self.check_deadline()
            return key == self._checkpoint["pending"]
        if key != self._checkpoint.get("pending"):
            self._checkpoint.setdefault("expires_at", _now_ms() + approval_ttl_ms())
            self._checkpoint["next_pending"] = key
            await self._save()
        self.check_deadline()
        if await _invoke(self._journal.pending, record) is not True:
            return False
        self._select(key)
        return True


class _ReadCheckpoint:
    """Persist projected results only after a whole batch succeeds."""

    def __init__(self, checkpoint, save):
        self._checkpoint = checkpoint
        self._save = save
        self._restored = checkpoint.get("facts", {}).copy()

    async def read(self, operations, call, context):
        key = _fingerprint(call)
        if "facts" in self._checkpoint and key in self._restored:
            await operations.require(call["name"], context)
            return deepcopy(self._restored[key])
        return deepcopy(await operations.read(call["name"], call["args"], context))

    async def record(self, calls, results):
        if "facts" not in self._checkpoint:
            self._restored.clear()
        facts = self._checkpoint.setdefault("facts", {})
        for call, result in zip(calls, results, strict=True):
            facts[_fingerprint(call)] = deepcopy(result)
        await self._save()


class _ThreadSteering:
    def __init__(self, source, turns, persist):
        self.peek = source.peek
        self._source = source
        self._turns = turns
        self._persist = persist

    async def ack(self, text):
        self._turns.append(text)
        await self._persist()
        await _invoke(self._source.ack, text)


async def _stream(run, question, options):
    queue = asyncio.Queue()
    observer = options.pop("on_event", None)

    async def publish(event):
        queue.put_nowait(event)
        if observer is not None:
            await _invoke(observer, deepcopy(event))

    task = asyncio.create_task(run(question, on_event=publish, **options))
    task.add_done_callback(lambda _: queue.put_nowait(None))
    try:
        while (event := await queue.get()) is not None and event["type"] != "run.completed":
            yield event
        result = await task
        yield {
            **(event or {"type": "run.completed", "sequence": 1}),
            "run_id": result.run_id,
            "status": result.status,
            "result": result,
        }
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        if not task.cancelled():
            task.result()  # Surface settlement failures on early close.


def _dialogue(pairs):
    if not isinstance(pairs, (list, tuple)):
        raise ValueError("Invalid thread history")
    prior = []
    for pair in pairs:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2 or not all(isinstance(s, str) for s in pair):
            raise ValueError("Invalid thread history")
        prior.append(tuple(pair))
    return prior


class Thread:
    """Serialize turns in one conversation and retain completed question and answer pairs."""

    def __init__(self, agent, thread_id=None, *, scope=None):
        """Bind the conversation to an agent and optionally restore a stored ID."""
        if isinstance(scope, (tuple, list)):
            if not scope or any(not isinstance(part, str) or not part.strip() for part in scope):
                raise ValueError("Invalid thread scope")
            scope = tuple(scope)
        elif (scope is not None or agent._storage is not None) and (not isinstance(scope, str) or not scope.strip()):
            raise ValueError("Invalid thread scope")
        self._scope = scope
        self._agent = agent
        self._lock = asyncio.Lock()
        self._prior = []
        self._tools = None
        self._checkpoint = None
        self._receipt = None
        self._new = thread_id is None
        self.id = str(uuid.uuid4()) if self._new else thread_id

    def _restore(self, snapshot):
        if not snapshot or snapshot["scope"] != self._stored_scope() or snapshot["id"] != self.id:
            raise _ThreadError("thread_not_found")
        self._tools = snapshot.get("tools")
        self._prior = _dialogue(snapshot["prior"])
        self._checkpoint = snapshot.get("checkpoint")
        self._receipt = snapshot.get("receipt")

    def _stored_scope(self):
        return list(self._scope) if isinstance(self._scope, tuple) else self._scope

    def _snapshot(self):
        """Return the current local history, scope, tool names and any checkpoint for trusted storage."""
        data = {"id": self.id, "scope": self._stored_scope(), "prior": list(self._prior)}
        if self._tools is not None:
            data["tools"] = list(self._tools)
        if self._checkpoint:
            data["checkpoint"] = deepcopy(self._checkpoint)
        if self._receipt:
            data["receipt"] = self._receipt.copy()
        return data

    @asynccontextmanager
    async def _session(self):
        async with self._lock:
            if self._agent._storage is None:
                yield None
                return
            async with self._agent._storage(self._scope, self.id) as row:
                saved = await row.load()
                if self._new and saved is None:
                    # An earlier attempt can fail before the initial checkpoint reaches storage.
                    self._checkpoint = None
                else:
                    self._restore(saved)
                yield row

    async def _save(self, row):
        if row is not None:
            await row.save(self._snapshot())
            self._new = False

    def _prepare(self, row, question, options, recover=None, decision=None):
        if decision:
            if not self._checkpoint or self._checkpoint.get("interrupt_id") != decision[0]:
                raise _ThreadError("invalid_request")
            recover = self._checkpoint["run_id"]
        if recover is not None:
            checkpoint = self._checkpoint
            if not checkpoint or checkpoint["run_id"] != recover:
                raise _ThreadError("thread_conflict")
            if checkpoint.get("budget_scope") != budget_scope(options.get("budget")):
                raise _ThreadError("thread_conflict")
            options["run_id"] = recover
            question = checkpoint["question"]
        elif self._checkpoint:
            raise _ThreadError("thread_conflict")
        journal = None
        operations = self._agent._operations
        if recover is not None and operations.version is None:
            raise _ThreadError("thread_conflict")
        if row is not None and operations.version is not None:
            if not isinstance(question, str) or not question.strip():
                raise ValueError("Expected a question")
            if options.get("output") is not None:
                raise ValueError("Structured output cannot be checkpointed")
            run_id = options.setdefault("run_id", str(uuid.uuid4()))
            if not isinstance(run_id, str) or not run_id.strip():
                raise ValueError("Invalid run ID")
            actions = operations.has_actions
            if (
                recover is not None
                and not checkpoint.get("pending")
                and checkpoint.get("version") != operations.version
            ):
                raise _ThreadError("thread_conflict")
            if recover is not None and actions != ("pending" in self._checkpoint):
                raise _ThreadError("thread_not_found")
            if actions:
                factory = getattr(row, "journal", None)
                if not callable(factory) or (journal := factory(run_id)) is None:
                    raise ValueError("Durable actions require row.journal(run_id)")
            if recover is None:
                self._receipt = None
                self._checkpoint = dict(
                    version=operations.version,
                    run_id=run_id,
                    question=question,
                    budget_scope=budget_scope(options.get("budget")),
                )
                if actions:
                    self._checkpoint["pending"] = None
            if actions:
                journal = _RecoveryJournal(journal, self._checkpoint, lambda: self._save(row), decision)
        messages = [question]
        if options.get("steering") is not None:

            async def persist():
                if self._checkpoint is not None:
                    self._checkpoint.pop("facts", None)
                    self._checkpoint["question"] = "\n".join(messages)
                    await self._save(row)

            options["steering"] = _ThreadSteering(options["steering"], messages, persist)
        return messages, journal

    async def _finish(self, row, messages, result):
        question = "\n".join(messages)
        if result.finish_reason == "completed":
            self._prior.append((question, result.text))
        if self._checkpoint and (
            result.interrupt is not None
            or result.finish_reason in ("thread_conflict", "outcome_unknown")
            or (self._checkpoint.get("pending") and result.status == "budget_exceeded")
        ):
            self._checkpoint["question"] = question
        else:
            self._checkpoint = None
        if row is None:
            if result.finish_reason != "completed":
                return
            threads = self._agent._threads
            key = self._scope, self.id
            threads[key] = self
            threads.move_to_end(key)
            if len(threads) > 100:
                threads.popitem(last=False)
            self._new = False
        elif result.finish_reason == "completed" or self._agent._operations.version is not None:
            # A versioned run must also persist checkpoint cleanup after a failed turn.
            await self._save(row)

    async def _run(self, question, options, recover=None, decision=None):
        try:
            return await self._submit(question, options, recover, decision)
        except _ThreadError as error:
            return Result(
                None,
                error.code,
                Usage(0, 0, 0, 0),
                thread_id=self.id,
                error_code=error.code,
                run_id=options.get("run_id") or recover or str(uuid.uuid4()),
            )

    async def _submit(self, question, options, recover, decision):
        thread = self
        key = self._scope, self.id
        agent = self._agent
        options["budget"] = agent._account(options.get("budget"))
        if agent._storage is None and not self._new:
            thread = agent._running.get(key) or agent._threads.get(key, self)
        async with _deadline(options), thread._session() as row:
            if row is None:
                # Wait on the first turn's lock, then check that it committed.
                # Only the original handle can retry a failed first exchange.
                if not self._new and agent._threads.get(key) is not thread:
                    raise _ThreadError("thread_not_found")
                agent._running[key] = thread
            try:
                return await thread._run_locked(row, question, options, recover, decision)
            finally:
                if row is None:
                    del agent._running[key]

    async def _run_locked(self, row, question, options, recover, decision):
        if decision and self._receipt and not self._checkpoint:
            receipt = self._receipt
            key, approved = decision
            if resume_decision(receipt["state"], approved, key == receipt["id"], False, True) != "acknowledge":
                raise _ThreadError("invalid_request")
            text = "Action completed." if approved else "Action declined. No action taken."
            return Result(text, "completed", Usage(0, 0, 0, 0), run_id=receipt["run_id"], thread_id=self.id)
        messages, journal = self._prepare(row, question, options, recover, decision)
        if decision and not decision[1]:
            record = await journal.load()
            if record["state"] == "pending" and not await _cancel_record(journal, record):
                raise _ThreadError("thread_conflict")
            result = Result(
                "Action declined. No action taken.", "completed", Usage(0, 0, 0, 0), run_id=options["run_id"]
            )
        else:

            async def bind_catalog(catalog):
                # Bind the exact tools offered before any prior answer can be consumed.
                names = sorted(entry["name"] for entry in catalog)
                if self._tools != names and (self._prior or question is None):
                    raise _ThreadError("thread_not_found")
                self._tools = names
                if self._checkpoint is not None:
                    if question is not None:
                        await self._save(row)
                    return _ReadCheckpoint(self._checkpoint, lambda: self._save(row))

            result = await self._agent._run(messages[0], self._prior, journal, bind_catalog, **options)
        if result.finish_reason == "completed" and self._checkpoint and self._checkpoint.get("pending"):
            self._receipt = dict(
                id=self._checkpoint["interrupt_id"],
                run_id=result.run_id,
                state="declined" if decision and not decision[1] else "completed",
            )
        await self._finish(row, messages, result)
        return replace(result, thread_id=self.id)

    async def run(self, question, **options) -> Result:
        """Run a question with the conversation history and save the exchange on completion."""
        return await self._run(question, options)

    async def resume(self, *, interrupt_id, approved: bool, context=None, budget=None):
        """Approve or decline the exact pending action in this stored conversation. The host rechecks approval."""
        if not isinstance(interrupt_id, str) or not interrupt_id.strip() or type(approved) is not bool:
            raise ValueError("Expected an interrupt ID and boolean decision")
        return await self._run(None, dict(context=context, budget=budget), decision=(interrupt_id, approved))

    async def recover(self, run_id, **options):
        """Recover a checkpoint by run ID with its original journal. Recovery never grants approval."""
        if self._agent._storage is None or not run_id:
            raise ValueError("Recovery requires storage and a run ID")
        return await self._run(None, options, run_id)

    async def discard(self, run_id, *, budget=None):
        """Return True when the matching checkpoint is cleared. A claimed write requires reconciliation."""
        try:
            return await self._discard(run_id, self._agent._account(budget))
        except _ThreadError:
            return False

    async def _discard(self, run_id, budget):
        async with self._session() as row:
            checkpoint = self._checkpoint
            if not checkpoint or checkpoint["run_id"] != run_id:
                return False
            if checkpoint.get("budget_scope") != budget_scope(budget):
                return False
            if "pending" in checkpoint:
                journal = row.journal(run_id)
                if journal is None:
                    return False
                record = await _invoke(journal.load)
                # A previous attempt may have committed the cancellation but
                # failed to save the thread. Accept only that exact cancellation.
                matches = _matching_key(checkpoint, record) is not None
                if not checkpoint.get("pending") and not matches:
                    # Only the host can prove absence and reserve the ID in one transaction.
                    cancelled = dict(operation=run_id, question=checkpoint["question"], state="cancelled")
                    if checkpoint.get("budget_scope"):
                        cancelled["budgetScope"] = checkpoint["budget_scope"]
                    if record is None:
                        if await _invoke(journal.cancel, None, cancelled) is not True:
                            return False
                    elif record != cancelled:
                        return False
                # The scoped checkpoint identifies the exact pending request even
                # if the owner can no longer execute the action. The journal must
                # still check ownership and compare the record atomically.
                elif (
                    not matches
                    or record.get("state") not in ("pending", "cancelled")
                    or record.get("operation") != run_id
                    or (record["state"] == "pending" and not await _cancel_record(journal, record))
                ):
                    return False
            self._checkpoint = None
            await self._save(row)
            return True

    def run_streamed(self, question, **options):
        """Yield progress for this turn and save the conversation before yielding the final Result event."""
        return _stream(self.run, question, options)
