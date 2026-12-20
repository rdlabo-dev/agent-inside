"""Host-owned conversation snapshots. Store only completed question/answer pairs."""

import asyncio
import uuid
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import replace

from ._contracts import Result, Usage, _attach_usage
from ._driver import run_turn
from ._journal import _cancel_record, _matching_key, _ReadCheckpoint, _RecoveryJournal, _retire_offer, _ThreadError
from ._turn import resume_decision
from ._utils import _deadline, _invoke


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
            task.result()  # Surface failures on early close.


def _dialogue(pairs):
    if not isinstance(pairs, (list, tuple)):
        raise ValueError("Invalid thread history")
    prior = []
    for pair in pairs:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2 or not all(isinstance(s, str) for s in pair):
            raise ValueError("Invalid thread history")
        prior.append(tuple(pair))
    return prior


def _valid_decision(interrupt_id, approved):
    return isinstance(interrupt_id, str) and bool(interrupt_id.strip()) and type(approved) is bool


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

    async def _prepare(self, row, question, options, recover=None, decision=None):
        if decision:
            if not self._checkpoint or self._checkpoint.get("interrupt_id") != decision[0]:
                raise _ThreadError("invalid_request")
            recover = self._checkpoint["run_id"]
        if recover is not None:
            checkpoint = self._checkpoint
            if not checkpoint or checkpoint["run_id"] != recover:
                raise _ThreadError("thread_conflict")
            options["run_id"] = recover
            question = checkpoint["question"]
        elif self._checkpoint and (row is None or self._agent._operations.version is None):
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
            if recover is None and self._checkpoint:
                previous = self._checkpoint
                if previous["run_id"] == run_id or not (previous.get("pending") or previous.get("next_pending")):
                    raise _ThreadError("thread_conflict")
                factory = getattr(row, "journal", None)
                if not callable(factory) or (old := factory(previous["run_id"])) is None:
                    raise _ThreadError("thread_conflict")
                if not await _retire_offer(old, previous, await _invoke(old.load), expired_only=True):
                    raise _ThreadError("thread_conflict")
                self._checkpoint = None
                await self._save(row)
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
            result.interrupt is not None or result.finish_reason in ("thread_conflict", "outcome_unknown")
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
        result = None
        thread = self
        key = self._scope, self.id
        agent = self._agent
        if agent._storage is None and not self._new:
            thread = agent._running.get(key) or agent._threads.get(key, self)
        try:
            async with _deadline(options), thread._session() as row:
                if row is None:
                    # Wait on the first turn's lock, then check that it committed.
                    # Only the original handle can retry a failed first exchange.
                    if not self._new and agent._threads.get(key) is not thread:
                        raise _ThreadError("thread_not_found")
                    agent._running[key] = thread
                try:
                    result, messages = await thread._run_locked(row, question, options, recover, decision)
                    if messages is not None:
                        await thread._finish(row, messages, result)
                    return replace(result, thread_id=self.id)
                finally:
                    if row is None:
                        del agent._running[key]
        except _ThreadError as error:
            return Result(
                None,
                error.code,
                getattr(error, "usage", Usage(0, 0, 0, 0)),
                thread_id=self.id,
                error_code=error.code,
                run_id=options.get("run_id") or recover or str(uuid.uuid4()),
            )
        except BaseException as error:
            # Both row.save and the transaction's final commit may fail.
            if result is not None:
                _attach_usage(error, result.usage)
            raise

    async def _run_locked(self, row, question, options, recover, decision):
        if decision and self._receipt and not self._checkpoint:
            receipt = self._receipt
            key, approved = decision
            if resume_decision(receipt["state"], approved, key == receipt["id"], False, True) != "acknowledge":
                raise _ThreadError("invalid_request")
            text = "Action completed." if approved else "Action declined. No action taken."
            return Result(text, "completed", Usage(0, 0, 0, 0), run_id=receipt["run_id"]), None
        messages, journal = await self._prepare(row, question, options, recover, decision)
        if decision and not decision[1]:
            record = await journal.load()
            if record["state"] == "pending" and not await _cancel_record(journal, record, "declined"):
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

            result = await run_turn(
                self._agent._model, self._agent._operations, messages[0], self._prior, journal, bind_catalog, **options
            )
        if result.finish_reason == "completed" and self._checkpoint and self._checkpoint.get("pending"):
            self._receipt = dict(
                id=self._checkpoint["interrupt_id"],
                run_id=result.run_id,
                state="declined" if decision and not decision[1] else "completed",
            )
        return result, messages

    async def run(self, question, **options) -> Result:
        """Run a question with the conversation history and save the exchange on completion."""
        return await self._run(question, options)

    async def pending(self, *, context=None):
        """Read the live Interrupt, a claimed operation marker or None without dispatching a turn."""
        try:
            async with self._session() as row:
                checkpoint = self._checkpoint
                operations = self._agent._operations
                if (
                    row is None
                    or not checkpoint
                    or not checkpoint.get("pending")
                    or checkpoint.get("version") != operations.version
                ):
                    return None
                names = sorted([entry["name"] async for entry in operations.available(context, writes=True)])
                if names != self._tools:
                    return None
                journal = row.journal(checkpoint["run_id"])
                if journal is None:
                    return None
                record = await _invoke(journal.load)
                if _matching_key(checkpoint, record) != checkpoint["pending"] or record["call"]["name"] not in names:
                    return None
                if record["state"] == "claimed":
                    return {"status": "outcome_unknown", "interrupt_id": checkpoint["interrupt_id"]}
                if record["state"] == "pending":
                    return _RecoveryJournal(journal, checkpoint, lambda: self._save(row), None).public_interrupt(record)
        except _ThreadError:
            return None

    async def resume(self, *, interrupt_id, approved: bool, context=None, limits=None):
        """Approve or decline the exact pending action in this stored conversation. The host rechecks approval."""
        if not _valid_decision(interrupt_id, approved):
            raise ValueError("Expected an interrupt ID and boolean decision")
        return await self._run(None, dict(context=context, limits=limits), decision=(interrupt_id, approved))

    async def recover(self, run_id, **options):
        """Recover a checkpoint by run ID with its original journal. Recovery never grants approval."""
        if self._agent._storage is None or not run_id:
            raise ValueError("Recovery requires storage and a run ID")
        return await self._run(None, options, run_id)

    async def discard(self, run_id):
        """Return True when the matching checkpoint is cleared. A claimed write requires reconciliation."""
        try:
            return await self._discard(run_id)
        except _ThreadError:
            return False

    async def _discard(self, run_id):
        async with self._session() as row:
            checkpoint = self._checkpoint
            if not checkpoint or checkpoint["run_id"] != run_id:
                return False
            if "pending" in checkpoint:
                journal = row.journal(run_id)
                if journal is None:
                    return False
                record = await _invoke(journal.load)
                # A previous attempt may have committed the cancellation but
                # failed to save the thread. Accept only that exact cancellation.
                if not checkpoint.get("pending") and _matching_key(checkpoint, record) is None:
                    # Only the host can prove absence and reserve the ID in one transaction.
                    cancelled = dict(operation=run_id, question=checkpoint["question"], state="cancelled")
                    if record is None:
                        if await _invoke(journal.cancel, None, cancelled) is not True:
                            return False
                    elif record != cancelled:
                        return False
                # The scoped checkpoint identifies the exact pending request even
                # if the owner can no longer execute the action. The journal must
                # still check ownership and compare the record atomically.
                elif not await _retire_offer(journal, checkpoint, record):
                    return False
            self._checkpoint = None
            await self._save(row)
            return True

    def run_streamed(self, question, **options):
        """Yield progress for this turn and save the conversation before yielding the final Result event."""
        return _stream(self.run, question, options)
