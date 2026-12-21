"""Host-owned conversation snapshots. Store only completed question/answer pairs."""

import asyncio
import uuid
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import replace

from ._contracts import _COMPLETED_ACTION, Result, Usage, _attach_usage, _Claim
from ._driver import run_turn
from ._journal import (
    _ActionJournal,
    _cancel_record,
    _expire_offer,
    _LockedJournal,
    _matching_key,
    _ThreadError,
)
from ._turn import resume_decision
from ._utils import _deadline, _invoke

_DECLINED_ACTION = "Action declined. No action taken."


class _ThreadSteering:
    def __init__(self, source, turns):
        self.peek = source.peek
        self._source = source
        self._turns = turns

    async def ack(self, text):
        self._turns.append(text)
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
            "status": result.finish_reason,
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

    def __init__(self, agent, thread_id=None):
        """Bind the conversation to an agent and optionally restore a stored ID."""
        if thread_id is not None and (not isinstance(thread_id, str) or not thread_id.strip()):
            raise ValueError("Invalid thread ID")
        self._agent = agent
        self._lock = asyncio.Lock()
        self._prior = []
        self._tools = None
        self._action = None
        self._receipt = None
        self._new = thread_id is None
        self.id = str(uuid.uuid4()) if self._new else thread_id

    def _restore(self, snapshot):
        if not snapshot or "scope" in snapshot or snapshot["id"] != self.id:
            raise _ThreadError("thread_not_found")
        if "checkpoint" in snapshot:
            raise _ThreadError("thread_conflict")
        self._tools = snapshot.get("tools")
        self._prior = _dialogue(snapshot["prior"])
        self._action = snapshot.get("action")
        self._receipt = snapshot.get("receipt")

    def _snapshot(self):
        """Return the current local history, tool names and any action for trusted storage."""
        data = {"id": self.id, "prior": list(self._prior)}
        if self._tools is not None:
            data["tools"] = list(self._tools)
        if self._action:
            data["action"] = deepcopy(self._action)
        if self._receipt:
            data["receipt"] = self._receipt.copy()
        return data

    @asynccontextmanager
    async def _session(self):
        async with self._lock:
            if self._agent._storage is None:
                yield None
                return
            fresh = False
            try:
                async with self._agent._storage(self.id) as row:
                    saved = await row.load()
                    fresh = self._new and saved is None
                    if fresh:
                        saved = {"id": self.id, "prior": []}
                    else:
                        self._new = False
                    self._restore(saved)
                    yield row
            except BaseException:
                # A first save can succeed before the transaction rolls back.
                # Reload on retry even if the commit outcome was unknown.
                if fresh:
                    self._new = True
                raise

    async def _save(self, row):
        if row is not None:
            await row.save(self._snapshot())
            self._new = False

    def _journal_for(self, row, action):
        if "record" in action:
            return _LockedJournal(action, lambda: self._save(row))
        factory = getattr(row, "journal", None)
        return factory(action["run_id"]) if callable(factory) else None

    async def _prepare(self, row, question, options, decision):
        operations = self._agent._operations
        version = operations.version
        action = self._action
        journal = None
        if action and (row is None or not operations.supports_approvals):
            raise _ThreadError("thread_conflict")
        if decision:
            # Check access before matching an ID, even for refusals.
            if action:
                await self._require_current_tools(options.get("context"))
            if action and action.get("next_id") == decision[0]:
                action.update(pending=action.pop("next_pending"), interrupt_id=action.pop("next_id"))
            if not action or action.get("interrupt_id") != decision[0]:
                raise _ThreadError("invalid_request")
            if decision[1] and action["version"] != version:
                raise _ThreadError("thread_conflict")
            options["run_id"] = action["run_id"]
            question = action["question"]
        elif row is not None and operations.supports_approvals:
            if not isinstance(question, str) or not question.strip():
                raise ValueError("Expected a question")
            run_id = options.setdefault("run_id", str(uuid.uuid4()))
            if not isinstance(run_id, str) or not run_id.strip():
                raise ValueError("Invalid run ID")
            if action:
                old = self._journal_for(row, action)
                if (
                    old is None
                    or action["run_id"] == run_id
                    or not await _expire_offer(old, action, await _invoke(old.load))
                ):
                    raise _ThreadError("thread_conflict")
                self._action = None
                await self._save(row)
            self._receipt = None
            self._action = dict(version=version, run_id=run_id, pending=None)
            if not hasattr(row, "journal"):
                self._action["record"] = None
        messages = [question]
        if self._action:
            storage = self._journal_for(row, self._action)
            if storage is None:
                raise _ThreadError("thread_conflict")

            async def save_offer():
                self._action["question"] = "\n".join(messages)
                await self._save(row)

            journal = _ActionJournal(storage, self._action, save_offer, decision)
        if options.get("steering") is not None:
            options["steering"] = _ThreadSteering(options["steering"], messages)
        return messages, journal

    async def _finish(self, row, messages, result):
        question = "\n".join(messages)
        if result.finish_reason == "completed":
            self._prior.append((question, result.text))
        if self._action:
            self._action["question"] = question
        offered = self._action and (self._action.get("pending") or self._action.get("next_pending"))
        if not offered or (
            result.interrupt is None and result._runtime_reason not in ("thread_conflict", "outcome_unknown")
        ):
            self._action = None
        if row is None:
            if result.finish_reason != "completed":
                return
            threads = self._agent._threads
            key = self.id
            threads[key] = self
            threads.move_to_end(key)
            if len(threads) > 100:
                threads.popitem(last=False)
            self._new = False
        elif result.finish_reason == "completed" or offered:
            await self._save(row)

    async def _run(self, question, options, decision=None):
        result = None
        thread = self
        key = self.id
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
                    result, messages = await thread._run_locked(row, question, options, decision)
                    if messages is not None:
                        await thread._finish(row, messages, result)
                    return replace(result, thread_id=self.id)
                finally:
                    if row is None:
                        del agent._running[key]
        except _ThreadError as error:
            return Result._from_runtime(
                None,
                error.code,
                getattr(error, "usage", Usage(0, 0, 0, 0)),
                thread_id=self.id,
                error_code=error.code,
                run_id=options.get("run_id") or str(uuid.uuid4()),
            )
        except BaseException as error:
            # Both row.save and the transaction's final commit may fail.
            if result is not None:
                _attach_usage(error, result.usage)
            raise

    async def _require_current_tools(self, context):
        operations = self._agent._operations
        names = sorted([entry["name"] async for entry in operations.available(context, writes=True)])
        if names != self._tools:
            raise _ThreadError("thread_not_found")
        return names

    async def _run_locked(self, row, question, options, decision):
        if decision and self._receipt and not self._action:
            await self._require_current_tools(options.get("context"))
            receipt = self._receipt
            key, approved = decision
            if receipt["state"] == "not_executed" and approved and key == receipt["id"]:
                return Result._from_runtime(
                    None,
                    "not_executed",
                    Usage(0, 0, 0, 0),
                    run_id=receipt["run_id"],
                ), None
            resolution = resume_decision(receipt["state"], approved, key == receipt["id"], False, True)
            if resolution != "acknowledge":
                raise _ThreadError("invalid_request" if resolution == "mismatch" else "thread_conflict")
            text = _COMPLETED_ACTION if approved else _DECLINED_ACTION
            return Result(
                text, "completed", Usage(0, 0, 0, 0), run_id=receipt["run_id"], action_status=receipt["state"]
            ), None
        messages, journal = await self._prepare(row, question, options, decision)
        if decision and not decision[1]:
            record = await journal.load()
            if record["state"] == "pending" and not await _cancel_record(journal, record, "declined"):
                raise _ThreadError("thread_conflict")
            result = Result(_DECLINED_ACTION, "completed", Usage(0, 0, 0, 0), run_id=options["run_id"])
        else:

            def bind_catalog(catalog):
                # Bind the exact tools offered before any prior answer can be consumed.
                names = sorted(entry["name"] for entry in catalog)
                if self._tools != names and (self._prior or question is None):
                    raise _ThreadError("thread_not_found")
                self._tools = names

            result = await run_turn(
                self._agent._model,
                self._agent._reviewer,
                self._agent._operations,
                messages[0],
                self._prior,
                journal,
                bind_catalog,
                **options,
            )
        if result.action_status == "not_executed":
            self._receipt = dict(id=decision[0], run_id=result.run_id, state="not_executed")
            return result, messages
        if result.finish_reason == "completed" and self._action and self._action.get("pending"):
            self._receipt = dict(
                id=self._action["interrupt_id"],
                run_id=result.run_id,
                state="declined" if decision and not decision[1] else "completed",
            )
        if result.finish_reason == "completed" and self._receipt:
            result = replace(result, action_status=self._receipt["state"])
        return result, messages

    async def run(self, question, **options) -> Result:
        """Run a question with the conversation history and save the exchange on completion."""
        return await self._run(question, options)

    async def pending(self, *, context=None):
        """Read the live Interrupt, a claimed operation marker or None without dispatching a turn."""
        try:
            async with self._session() as row:
                action = self._action
                operations = self._agent._operations
                if row is None or not action or action.get("version") != operations.version:
                    return None
                names = await self._require_current_tools(context)
                journal = self._journal_for(row, action)
                if journal is None:
                    return None
                record = await _invoke(journal.load)
                key = _matching_key(action, record)
                if key is None or record["call"]["name"] not in names:
                    return None
                binding = _ActionJournal(journal, action, lambda: self._save(row), None)
                binding.select(key)
                if record["state"] == "claimed":
                    return _Claim(action["interrupt_id"])
                if record["state"] == "pending":
                    return binding.public_interrupt(record)
        except _ThreadError:
            return None

    async def resume(self, *, interrupt_id, approved: bool, context=None, limits=None):
        """Approve or decline the exact pending action in this stored conversation. The host rechecks approval."""
        if not _valid_decision(interrupt_id, approved):
            raise ValueError("Expected an interrupt ID and boolean decision")
        return await self._run(None, dict(context=context, limits=limits), decision=(interrupt_id, approved))

    def run_streamed(self, question, **options):
        """Yield progress for this turn and save the conversation before yielding the final Result event."""
        return _stream(self.run, question, options)
