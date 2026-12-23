from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Sequence
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import replace
from typing import Any, Unpack, overload
from uuid import uuid4

from pydantic import TypeAdapter, ValidationError
from typing_extensions import TypeVar

from ._callbacks import ChoiceReviewer, ReviewAdapter, resolve
from ._limits import Limit, check_request, usage
from ._log import emit, finish, observe
from ._types import Result, _Approval, _Read, _RunOptions, _Storage, _Tools

T = TypeVar("T", default=None)


def _unchanged(value, raw):
    # Never invoke equality on a validator's arbitrary Python objects.
    if type(value) is not type(raw):
        return False
    if type(raw) is list:
        return len(value) == len(raw) and all(_unchanged(v, r) for v, r in zip(value, raw, strict=True))
    if type(raw) is dict:
        return (
            len(value) == len(raw)
            and all(type(k) is str for k in value)
            and all(k in value and _unchanged(value[k], r) for k, r in raw.items())
        )
    return raw is None or (type(raw) in (bool, int, float, str) and value == raw)


class _UnsupportedFiles(Exception):
    pass


def now():
    return time.time_ns() // 1_000_000


class Agent[S: _Thread]:
    """Create a chat agent with a model, or supply actions and a version for model-free proposals."""

    @overload
    def __init__(
        self: Agent[_ApprovalThread],
        model: None = None,
        *,
        reviewer: Any = None,
        logger: logging.Logger | None = None,
        tools: _Tools,
        storage: _Storage | None = None,
        version: str,
    ) -> None: ...
    @overload
    def __init__(
        self: Agent[Thread],
        model: object,
        *,
        reviewer: Any = None,
        logger: logging.Logger | None = None,
        tools: Sequence[_Read[Any, ...]] = (),
        storage: _Storage | None = None,
        version: str | None = None,
    ) -> None: ...
    @overload
    def __init__(
        self: Agent[_ActionThread],
        model: object,
        *,
        reviewer: Any = None,
        logger: logging.Logger | None = None,
        tools: _Tools,
        storage: _Storage | None = None,
        version: str,
    ) -> None: ...
    def __init__(self, model=None, *, reviewer=None, tools=(), storage=None, version=None, logger=None):
        self._logger = logger
        self.version = version
        self.storage = storage
        self.model = model
        self.reviewer = model if reviewer is None else reviewer
        from ._turn import Turn

        self.tools = {}
        self.actions = {}
        facts = []
        ids = set()
        for fn in tools:
            if fn.id is not None:
                if fn.id in ids:
                    raise ValueError(f"Duplicate tool id: {fn.id}")
                ids.add(fn.id)
            name = fn.__name__
            self.tools[name] = fn
            fact = {"name": name}
            if model is not None:
                fact["description"] = fn.__doc__
            if hasattr(fn, "_prepare"):
                if fn._prepare is None:
                    raise TypeError("Agent actions need keyword-only context, revision and action_id")
                self.actions[name] = fn
                fact["estimate"] = fn.in_chat
            facts.append(fact)
        build = Turn.direct_catalog if model is None else Turn.catalog
        catalog = build(json.dumps(facts))
        if not catalog:
            raise ValueError("Duplicate tool name")
        self._catalog = {entry["name"]: entry for entry in json.loads(catalog)}
        if model is None and not self.actions:
            raise ValueError("A model or action is required")
        if self.actions and (not isinstance(version, str) or not version.strip()):
            raise ValueError("Actions need a version")
        for name, entry in self._catalog.items():
            self.tools[name] = self.tools[entry["source"]]

    def _spec(self, name, fn):
        entry = self._catalog[name]
        return {
            "description": entry["description"],
            "inputSchema": fn.inputs.model_json_schema(),
            "outputSchema": deepcopy(entry["outputSchema"])
            if "outputSchema" in entry
            else fn.outputs.json_schema(mode="serialization"),
        }

    def _store(self, storage):
        if storage is not None and self.storage is not None:
            raise ValueError("Supply storage only once")
        selected = self.storage if storage is None else storage
        if self.actions and selected is None:
            raise ValueError("Actions need storage")
        return selected

    async def restore(self, thread_id: str, *, context: Any = None, storage: _Storage | None = None) -> Result[None]:
        """Read a saved offer or receipt without executing a tool."""
        if not self.actions or not thread_id:
            raise ValueError("Expected an action thread ID")
        return await _ApprovalThread(self, thread_id).restore(context=context, storage=storage)

    async def run(
        self,
        question: str | dict[str, Any],
        *,
        context: Any = None,
        storage: _Storage | None = None,
        prior: Sequence[tuple[str, str]] | None = None,
        **options: Unpack[_RunOptions[T]],
    ) -> Result[T]:
        """Run one turn with optional prior question and answer pairs. Pass trusted application state in context.

        Supply scoped storage for actions. Pass {"approve": result.action_id} or {"reject": result.action_id} for a decision.
        Set approval_timeout_ms to a positive whole number of milliseconds per offer (default 15 minutes).
        Without a model, pass a dictionary with `name` and `args` in place of the question to propose an action.
        """
        if isinstance(question, dict) and ("approve" in question or "reject" in question):
            from ._turn import Turn

            if not self.actions or len(question) != 1 or options or prior is not None:
                raise TypeError("Expected one decision")
            key, action_id = next(iter(question.items()))
            thread_id = Turn.action_thread(action_id) if isinstance(action_id, str) else None
            if not thread_id:
                raise TypeError("Expected an action ID from the displayed offer")
            return await _ApprovalThread(self, thread_id).resume(
                action_id=action_id, approved=key == "approve", context=context, storage=storage
            )
        if self.model is None:
            timeout = options.pop("approval_timeout_ms", None)
            if not isinstance(question, dict) or set(question) != {"name", "args"} or options or prior is not None:
                raise TypeError("Expected a direct action with name and args")
            return await _Thread(self, None)._request(
                {"op": "propose", "proposal": deepcopy(question)}, context, storage=storage, approval_timeout_ms=timeout
            )
        if isinstance(question, dict) and set(question) == {"threadId", "question"}:
            if not question["threadId"] or prior is not None or not isinstance(question["question"], str):
                raise TypeError("Expected a thread and question")
            return await self.thread(id=question["threadId"]).run(
                question["question"], context=context, storage=storage, **options
            )
        if not isinstance(question, str):
            raise TypeError("Expected a question")
        if self.actions:
            return await self.thread()._request(
                {"op": "run", "question": question}, context, storage=storage, prior=prior, **options
            )
        self._store(storage)
        return await self._drive(question, context, None, None, prior=prior, **options)

    async def handle(
        self,
        scope: Any,
        receive: Any,
        send: Any,
        *,
        context: Any = None,
        storage: _Storage | None = None,
        approval_timeout_ms: int | None = None,
        token_budget: int | None = None,
        instructions: str | None = None,
        ephemeral: dict[str, Any] | None = None,
    ) -> None:
        """Serve an ASGI chat request using context from the host."""
        from ._http import serve

        await serve(
            self,
            scope,
            receive,
            send,
            context,
            storage,
            approval_timeout_ms=approval_timeout_ms,
            token_budget=token_budget,
            instructions=instructions,
            ephemeral=ephemeral,
        )

    def thread(self, *, id: str | None = None) -> S:
        """Start a conversation or open a saved thread by ID. Without a model, an existing ID is required."""
        if self.model is None:
            if id is None:
                raise ValueError("A saved thread ID is required")
            return _ApprovalThread(self, id)
        return _ActionThread(self, id) if self.actions else Thread(self, id)

    def _visible_tools(self, context):
        return ((name, fn) for name, fn in self.tools.items() if fn._allowed(context))

    def _names(self, context):
        return [name for name, _ in self._visible_tools(context)]

    async def _drive(
        self,
        question,
        context,
        opening,
        save,
        *,
        approval_timeout_ms=None,
        token_budget=None,
        on_progress=None,
        output=None,
        files=(),
        instructions=None,
        ephemeral=None,
        prior=None,
    ):
        if self.model is None and (not opening or opening["op"] == "run"):
            raise TypeError("A model is required to run a question")
        if approval_timeout_ms is not None:
            if type(approval_timeout_ms) is not int or not 0 < approval_timeout_ms < 2**53 - now():
                raise ValueError("Invalid approval_timeout_ms")
            if opening is not None:
                opening["approvalTimeoutMs"] = approval_timeout_ms
        if token_budget is not None and usage(0, token_budget) is None:
            raise ValueError("Invalid token budget")
        adapter = TypeAdapter(output) if output is not None else None
        options = {}
        if adapter:
            options["output"] = adapter.json_schema()
            if options["output"].get("type") != "object":
                raise TypeError("Expected object output")
        from ._turn import Turn

        checked = []
        for media, data, *name in files:
            if name and (len(name) != 1 or not isinstance(name[0], str) or not Turn.valid_filename(name[0])):
                raise TypeError("Expected a filename")
            if not isinstance(media, str) or not isinstance(data, bytes):
                raise TypeError("Expected a media type and file bytes")
            media = Turn.media_type(media)
            if not media:
                raise ValueError("Expected a file media type")
            checked.append((media, data, *name))
        files = tuple(checked)
        question_bytes = len((question or "").encode())
        total = 0

        async def infer(cmd, *args, **kwargs):
            nonlocal total
            if files and not Turn.accepts_files(
                isinstance(self.reviewer, ChoiceReviewer), bool(kwargs.get("tools")), "tools" not in kwargs
            ):
                raise _UnsupportedFiles
            if "tools" in kwargs:
                kwargs.update(options)
            check_request([args, kwargs], question_bytes=question_bytes, total=total, budget=token_budget)
            if on_progress:
                on_progress("generate" if "tools" in kwargs else "review")
            if files:
                kwargs["files"] = files
            method = self.model.generate if "tools" in kwargs else self.reviewer.review
            start = time.perf_counter() if self._logger is not None else 0
            if self._logger is not None:
                name = cmd.get("proposal", {}).get("name")
                criteria = tuple(cmd.get("criteria", {}))
            response = await resolve(method(*args, **kwargs))
            value, tokens = response if isinstance(response, tuple) else (response, None)
            if self._logger is not None:
                count = usage(0, tokens)
                if "generate" in cmd:
                    emit(self._logger, logging.DEBUG, start, "generate", tokens=count)
                else:
                    verdict = value if type(value) is str and value in criteria else "invalid"
                    emit(
                        self._logger,
                        logging.DEBUG,
                        start,
                        "tool.review" if name is not None else "answer.review",
                        tool=name,
                        tokens=count,
                        verdict=verdict,
                    )
            total = usage(total, tokens)
            return value

        fields = dict(instructions=instructions, ephemeral=ephemeral, prior=prior)
        guidance = {key: value for key, value in fields.items() if value is not None}
        start = time.perf_counter() if self._logger is not None else 0
        operation = opening["op"] if opening else "run"
        try:
            result = await self._loop(question, context, opening, save, infer, on_progress, adapter, guidance)
        except _UnsupportedFiles:
            result = Result("error")
        except Limit as error:
            result = Result("limit", limit_reason=error.args[0])
        except BaseException:
            emit(self._logger, logging.ERROR, start, "turn", operation=operation, failed=True)
            raise
        result = replace(result, total_tokens=total)
        if self._logger is not None:
            finish(self._logger, start, operation, result)
        return result

    async def _loop(self, question, context, opening, save, infer, on_progress, adapter, guidance):
        from ._turn import Turn

        turn = Turn()
        value = {"open": opening, "guidance": guidance} if guidance else opening
        output = None
        checked = None
        while True:
            if opening and self._names(context) != opening["tools"]:
                raise PermissionError("Access denied")
            cmd = json.loads(turn.step(json.dumps(value, allow_nan=False)))
            if "claim" in cmd:
                cancelled = await save(cmd["save"], claiming=True)
                value = {"saved": True, "now": now(), "cancelled": cancelled}
                continue
            if "save" in cmd:
                await save(cmd["save"])
            if "empty" in cmd:
                return Result("completed")
            if "interrupt" in cmd:
                data = cmd["interrupt"]
                return Result(
                    "pending",
                    tool_id=data["toolId"],
                    summary=data["summary"],
                    changes=data["changes"],
                    warnings=data.get("warnings"),
                    expires_at=data["expiresAt"],
                    action_id=cmd["actionId"],
                )
            if "preview" in cmd:
                call = cmd["preview"]
                # Direct proposals and resumed approvals validate afresh in this turn.
                args = checked if checked is not None else call["args"]
                terms, commit = await observe(
                    self._logger, "preview", call["name"], self.actions[call["name"]]._prepare(args, context)
                )
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                write = {"revision": cmd["revision"], "action_id": cmd["actionId"]}
                value = await observe(self._logger, "execute", cmd["execute"]["name"], commit(write))
                continue
            if "complete" in cmd:
                return Result(
                    "completed",
                    cmd["complete"],
                    action_status=cmd.get("status"),
                    action_id=cmd.get("actionId"),
                    output=output,
                )
            if "stop" in cmd:
                return Result(cmd["stop"], limit_reason=cmd.get("limitReason"))
            if "read" in cmd:
                if on_progress:
                    on_progress("read")
                call = cmd["read"]
                value = {
                    "result": await observe(
                        self._logger, "read", call["name"], self.tools[call["name"]]._invoke(checked, context)
                    )
                }
                continue
            if "review" in cmd and checked is not None:
                # JSON transport can round a large integer. Python equality alone accepts 2**64 == float(2**64).
                submitted = json.dumps(value["calls"][0], sort_keys=True)
                if submitted != json.dumps(cmd["proposal"], sort_keys=True):
                    return Result("error")
            value, parsed = await self._model_step(cmd, question, context, infer)
            if "review" in cmd:
                continue
            checked = parsed
            if adapter:
                if value is None:
                    return Result("error")
                if "text" in value:
                    try:
                        # Pydantic accepts non-finite literals and can serialize them as null.
                        raw = json.dumps(json.loads(value["text"]), allow_nan=False)
                    except (TypeError, ValueError):
                        value = {"invalidOutput": True}
                        continue
                    try:
                        output = adapter.validate_json(raw, strict=True)
                        value = {"text": adapter.dump_json(output).decode()}
                    except ValidationError:
                        value = {"invalidOutput": True}
                    except (TypeError, ValueError):
                        return Result("error")

    async def _model_step(self, cmd, question, context, infer):
        if "screen" in cmd:
            question = cmd["screen"] + question
        history = cmd["history"]
        if any(not self.tools[row["call"]["name"]]._allowed(context) for row in history if "call" in row):
            raise PermissionError("Access denied")
        visible = dict(self._visible_tools(context))
        if "review" in cmd:
            from ._turn import Turn

            description = "Proposed answer"
            proposal = cmd["proposal"]
            if "name" in proposal:
                name = proposal["name"]
                if name not in visible:
                    raise PermissionError("Access denied")
                reads = [key for key in visible if self._catalog[key]["source"] not in self.actions]
                facts = {"fields": cmd.get("fields"), "input": visible[name].inputs.model_json_schema(), "reads": []}
                if name in reads and len(reads) > 1:
                    for key in reads:
                        spec = self._spec(key, visible[key])
                        facts["reads"].append(
                            [
                                key,
                                spec["inputSchema"],
                                spec["outputSchema"],
                                spec["description"] if cmd.get("sources") else None,
                            ]
                        )
                description = self._catalog[name]["description"] + Turn.review_context(json.dumps(facts))
            options = {"system": cmd["review"]}
            brief = cmd.get("agentBrief")
            if isinstance(self.reviewer, ChoiceReviewer):
                options.update(criteria=cmd["criteria"], brief=brief)
            elif isinstance(self.reviewer, ReviewAdapter):
                if brief is not None:
                    options.update(brief=brief, verdict_request="\n" + cmd["verdictRequest"])
            elif brief is not None:
                options["system"] += "\n" + json.dumps({"agentBrief": brief}, ensure_ascii=False)
            return await infer(cmd, question, proposal, history=history, description=description, **options), None

        if cmd.get("answerOnly"):
            visible = {}
        elif cmd.get("actionsOnly"):
            visible = {name: fn for name, fn in visible.items() if name in self.actions}
        specs = {name: self._spec(name, fn) for name, fn in visible.items()}
        value = await infer(cmd, question, tools=specs, system=cmd["generate"], history=history)
        if isinstance(value, dict) and "calls" in value:
            try:
                (call,) = value["calls"]
                # Reject overflow (1e999) and non-JSON values before validators run.
                json.dumps(call["args"], allow_nan=False)
                # Validators can mutate nested values. Preserve the original for review.
                parsed = visible[call["name"]].inputs.model_validate(deepcopy(call["args"]))
                fields = []
                for name, field in type(parsed).model_fields.items():
                    key = field.validation_alias or name
                    if (
                        isinstance(key, str)
                        and key in call["args"]
                        and _unchanged(getattr(parsed, name), call["args"][key])
                    ):
                        fields.append(key)
                return {"calls": [{"name": call["name"], "args": call["args"]}], "fields": fields}, parsed
            except (ValueError, TypeError, KeyError):
                return None, None
        return value, None


class _Thread:
    def __init__(self, agent, id):
        if id is not None and (not isinstance(id, str) or not id.strip()):
            raise ValueError("Cannot reopen thread")
        self.id = str(uuid4()) if id is None else id
        self._agent = agent
        self._fresh = id is None
        self._memory = None
        self._lock = asyncio.Lock()

    @asynccontextmanager
    async def _row(self, storage):
        if storage is not None:
            async with storage(self.id) as row:
                yield await row.load(), row.save
        else:
            if not self._fresh and self._memory is None:
                raise ValueError("Cannot reopen thread without storage")

            async def save(value):
                self._memory = value

            async with self._lock:
                yield self._memory, save

    async def _request(self, operation, context, *, approval=None, storage=None, **controls):
        async with self._row(self._agent._store(storage)) as (saved, write):

            async def save(value, *, claiming=False):
                if claiming:
                    if approval.cancelled():
                        raise asyncio.CancelledError
                    approval.claiming = True
                await write(value)
                self._fresh = False
                return claiming and approval.cancelled()

            names = self._agent._names(context)
            opening = {
                **operation,
                "actions": {
                    n: {"id": fn.id, "estimate": fn.in_chat} for n, fn in self._agent.actions.items() if n in names
                },
                "version": self._agent.version,
                "now": now(),
                "nextId": str(uuid4()),
                "id": self.id,
                "saved": saved,
                "fresh": self._fresh,
                "tools": names,
            }
            result = await self._agent._drive(operation.get("question"), context, opening, save, **controls)
            return result if self._fresh else replace(result, thread_id=self.id)


class Thread(_Thread):
    async def run(
        self, question: str, *, context: Any = None, storage: _Storage | None = None, **options: Unpack[_RunOptions[T]]
    ) -> Result[T]:
        """Continue the conversation with the current caller’s context."""
        if "prior" in options:
            return Result("thread_conflict")
        return await self._request({"op": "run", "question": question}, context, storage=storage, **options)


class _ApprovalThread(_Thread):
    async def resume(
        self, *, action_id: str, approved: bool, context: Any = None, storage: _Storage | None = None
    ) -> Result[None]:
        """Apply a human decision to the pending action identified by action_id."""
        operation = {"op": "resume", "decision": {"actionId": action_id, "approved": approved}}
        if approved is not True:
            return await self._request(operation, context, storage=storage)

        # Deliver cancellation requested by a synchronous approval callback before dispatch.
        await asyncio.sleep(0)
        # Keep the lock and transaction in one task through the final receipt.
        caller = asyncio.current_task()
        baseline = caller.cancelling()
        approval = _Approval(lambda: caller.cancelling() > baseline)
        task = asyncio.create_task(self._request(operation, context, storage=storage, approval=approval))
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            if not approval.claiming:
                task.cancel()
            while not task.done():
                try:
                    await asyncio.shield(task)
                except asyncio.CancelledError:
                    continue
            if not task.cancelled():
                task.result()
            raise

    async def restore(self, *, context: Any = None, storage: _Storage | None = None) -> Result[None]:
        """Restore the saved action. Verify unknown outcomes in your service before retrying."""
        return await self._request({"op": "restore"}, context, storage=storage)


class _ActionThread(Thread, _ApprovalThread):
    pass
