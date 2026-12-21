"""Host-owned conversation snapshots. Store only completed question/answer pairs."""

import asyncio
import uuid
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import replace

from ._contracts import _COMPLETED_ACTION, Result, Usage, _attach_usage, _Claim
from ._driver import _stream, run_turn
from ._journal import (
    _ActionJournal,
    _cancel_record,
    _expire_offer,
    _LockedJournal,
    _matching_key,
    _ThreadError,
)
from ._turn import resume_decision
from ._utils import _deadline, _invoke, _nonblank

_NO_USAGE = Usage(0, 0, 0, 0)
_DECLINED_ACTION = "Action declined. No action taken."


class _ThreadSteering:
    def __init__(self, source, turns):
        self.peek = source.peek
        self._source = source
        self._turns = turns

    async def ack(self, text):
        self._turns.append(text)
        await _invoke(self._source.ack, text)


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
    return _nonblank(interrupt_id) and type(approved) is bool


def _replay(receipt, decision):
    key, approved = decision
    state, run_id = receipt["state"], receipt["run_id"]
    matches = key == receipt["id"]
    if state == "not_executed" and approved and matches:
        return Result._from_runtime(None, state, _NO_USAGE, run_id=run_id)
    resolution = resume_decision(state, approved, matches, False, True)
    if resolution != "acknowledge":
        raise _ThreadError("invalid_request" if resolution == "mismatch" else "thread_conflict")
    text = _COMPLETED_ACTION if approved else _DECLINED_ACTION
    return Result(text, "completed", _NO_USAGE, run_id=run_id, action_status=state)


class Thread:
    """Serialize turns in one conversation and retain completed question and answer pairs."""

    def __init__(self, agent, thread_id=None):
        """Bind the conversation to an agent and optionally restore a stored ID."""
        if thread_id is not None and not _nonblank(thread_id):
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
        agent, key = self._agent, self.id
        if agent._storage is None:
            thread = self if self._new else agent._running.get(key) or agent._threads.get(key, self)
            async with thread._lock:
                # A resumed ID must wait for the first turn, then prove it committed.
                if not self._new and agent._threads.get(key) is not thread:
                    raise _ThreadError("thread_not_found")
                agent._running[key] = thread
                try:
                    yield thread, None
                finally:
                    del agent._running[key]
            return
        async with self._lock:
            fresh = False
            try:
                async with agent._storage(key) as row:
                    saved = await row.load()
                    fresh = self._new and saved is None
                    if fresh:
                        saved = {"id": self.id, "prior": []}
                    else:
                        self._new = False
                    self._restore(saved)
                    yield self, row
            except BaseException:
                # A first save can succeed before the transaction rolls back.
                # Reload on retry even if the commit outcome was unknown.
                if fresh:
                    self._new = True
                raise

    async def _save(self, row):
        if row is None:
            threads = self._agent._threads
            threads[self.id] = self
            threads.move_to_end(self.id)
            if len(threads) > 100:
                threads.popitem(last=False)
        else:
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
            if not _nonblank(question):
                raise ValueError("Expected a question")
            run_id = options.setdefault("run_id", str(uuid.uuid4()))
            if not _nonblank(run_id):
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
        if result.finish_reason == "completed" or offered:
            await self._save(row)

    async def _run(self, question, options, decision=None):
        result = None
        try:
            async with _deadline(options), self._session() as (thread, row):
                if decision and thread._receipt and not thread._action:
                    await thread._require_current_tools(options.get("context"))
                    result = _replay(thread._receipt, decision)
                else:
                    messages, journal = await thread._prepare(row, question, options, decision)
                    result = await thread._dispatch(messages[0], journal, options, decision)
                    await thread._finish(row, messages, result)
                return replace(result, thread_id=self.id)
        except _ThreadError as error:
            return Result._from_runtime(
                None,
                error.code,
                getattr(error, "usage", _NO_USAGE),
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
        names = sorted([name async for name in operations.available(context, writes=True)])
        if names != self._tools:
            raise _ThreadError("thread_not_found")
        return names

    async def _dispatch(self, question, journal, options, decision):
        if decision and not decision[1]:
            record = await journal.load()
            if record["state"] == "pending" and not await _cancel_record(journal, record, "declined"):
                raise _ThreadError("thread_conflict")
            result = Result(_DECLINED_ACTION, "completed", _NO_USAGE, run_id=options["run_id"])
        else:

            def bind_catalog(catalog):
                # Bind the exact tools offered before any prior answer can be consumed.
                names = sorted(entry["name"] for entry in catalog)
                if self._tools != names and (self._prior or decision):
                    raise _ThreadError("thread_not_found")
                self._tools = names

            result = await run_turn(self._agent, question, self._prior, journal, bind_catalog, **options)
        if result.action_status == "not_executed":
            self._receipt = dict(id=decision[0], run_id=result.run_id, state="not_executed")
            return result
        if result.finish_reason == "completed" and self._action and self._action.get("pending"):
            self._receipt = dict(
                id=self._action["interrupt_id"],
                run_id=result.run_id,
                state="declined" if decision and not decision[1] else "completed",
            )
        if result.finish_reason == "completed" and self._receipt:
            result = replace(result, action_status=self._receipt["state"])
        return result

    async def run(self, question, **options) -> Result:
        """Run a question with the conversation history and save the exchange on completion."""
        return await self._run(question, options)

    async def pending(self, *, context=None):
        """Read the live Interrupt, a claimed operation marker or None without dispatching a turn."""
        if self._agent._storage is None:
            return None
        try:
            async with self._session() as (_, row):
                action = self._action
                operations = self._agent._operations
                if not action or action.get("version") != operations.version:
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
