from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Sequence
from copy import deepcopy
from dataclasses import replace
from typing import Any, Unpack
from uuid import uuid4

from pydantic import TypeAdapter, ValidationError
from typing_extensions import TypeVar

from ._callbacks import ChoiceReviewer, ReviewAdapter, resolve, tool_description
from ._limits import Limit, PreflightLimit, check_request, omit_previous, record, usage
from ._log import emit, finish, observe
from ._storage import Conversation
from ._stream import stream_turn
from ._types import (
    Restored,
    Result,
    StreamResult,
    ThreadStorage,
    Usage,
    _AgentLimits,
    _Approval,
    _Completed,
    _HistoryOnly,
    _LimitReason,
    _Pending,
    _QuestionOptions,
    _Reason,
    _Receipt,
    _RestoredPending,
    _RestoredReceipt,
    _RestoredReply,
    _RestoredUnknown,
    _Result,
    _RunOptions,
    _Stop,
    _StreamObserver,
    _Tools,
    _Unknown,
)

T = TypeVar("T", default=str)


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


def _local_clock(zone: str):
    from datetime import datetime
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        local = datetime.fromtimestamp(now() / 1000, ZoneInfo(zone))
    except ZoneInfoNotFoundError as exc:
        raise ValueError("Unknown time_zone or missing time zone data") from exc
    weekday = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")[local.weekday()]
    return dict(zone=zone, weekday=weekday, local=local.isoformat(timespec="seconds"))


def now():
    return time.time_ns() // 1_000_000


_STANDALONE = object()
_UNAVAILABLE = object()


def _standalone(action, version, logger):
    return Agent(_STANDALONE, tools=[action], version=version, logger=logger)


class AgentError(RuntimeError):
    """A turn stopped by the agent. Inspect reason and limit_reason before retrying."""

    def __init__(self, reason: _Reason, limit_reason: _LimitReason | None = None):
        from ._turn import Turn

        super().__init__(Turn.stop_message(reason, limit_reason or ""))
        self.reason = reason
        self.limit_reason = limit_reason


def _result(outcome):
    if isinstance(outcome, _Stop):
        raise AgentError(outcome.reason, outcome.limit_reason)
    return outcome


class Agent:
    """Create a chat agent with a model and optional tools."""

    def __init__(
        self,
        model: object,
        *,
        reviewer: Any = None,
        limits: _AgentLimits | None = None,
        time_zone: str | None = None,
        tools: _Tools = (),
        version: str | None = None,
        logger: logging.Logger | None = None,
    ):
        if model is None:
            raise TypeError("A model is required")
        self._max_steps = None
        if limits is not None:
            if not isinstance(limits, dict) or limits.keys() - _AgentLimits.__annotations__.keys():
                raise TypeError("Expected a limits dictionary with optional max_steps")
            if "max_steps" in limits:
                steps = limits["max_steps"]
                if type(steps) is not int or not 1 <= steps <= 255:
                    raise ValueError("Expected limits['max_steps'] to be an integer from 1 to 255")
                self._max_steps = steps
        if model is _STANDALONE:
            model = None
        self._logger = logger
        self._time_zone = time_zone
        self.version = version
        self._tiers = None
        if isinstance(model, dict) and not hasattr(model, "generate"):
            if not all(
                callable(getattr(model.get(key), "generate", None)) for key in ("routine", "reasoning", "advanced")
            ):
                raise TypeError("Expected routine, reasoning and advanced models")
            self._tiers = model.copy()
            model = self._tiers["routine"]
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
            # Standalone receipts are scoped by tool ID, independent of the local function name.
            name = fn.id if model is None else fn.__name__
            self.tools[name] = fn
            fact = {"name": name}
            if model is not None:
                fact["description"] = tool_description(fn)
            if hasattr(fn, "_prepare"):
                if fn._prepare is None:
                    raise TypeError("Declare both revision and action_id as keyword-only parameters or omit both")
                self.actions[name] = fn
                fact["action"] = True
            facts.append(fact)
        catalog = Turn.catalog(json.dumps(facts))
        if not catalog:
            raise ValueError("Duplicate tool name")
        self._catalog = {entry["name"]: entry for entry in json.loads(catalog)}
        if self.actions and (not isinstance(version, str) or not version.strip()):
            raise ValueError("Actions need a version")

    def _spec(self, name, fn, input_schema=None):
        entry = self._catalog[name]
        spec = {
            "description": entry["description"],
            "inputSchema": fn.inputs.model_json_schema() if input_schema is None else input_schema,
        }
        if name not in self.actions:
            spec["outputSchema"] = fn.outputs.json_schema(mode="serialization")
        return spec

    async def restore(self, thread_id: str, *, context: Any = None, storage: ThreadStorage) -> Restored:
        """Read saved messages and the latest result without calling the model or executing a tool."""
        return _result(await self._restore(thread_id, context=context, storage=storage))

    async def _restore(self, thread_id, *, context, storage):
        if not thread_id:
            raise ValueError("Expected a thread ID")
        return await self._request(
            thread_id, {"op": "restore", "conversation": self.model is not None}, context, storage=storage
        )

    async def _propose(self, args, *, context, storage, preview=True, approval_timeout_ms=None):
        return _result(
            await self._request(
                None,
                {"op": "propose", "proposal": {"name": next(iter(self.actions)), "args": deepcopy(args)}},
                context,
                storage=storage,
                approval_timeout_ms=approval_timeout_ms,
                preview=preview,
            )
        )

    async def run(
        self,
        question: str | None = None,
        *,
        thread_id: str | None = None,
        context: Any = None,
        storage: ThreadStorage | None = None,
        **options: Unpack[_RunOptions[T]],
    ) -> Result[T]:
        """Pass a question and optional thread_id with scoped storage to continue a conversation. Pass trusted application state in context.

        Pass new_thread_id with a fresh UUID and storage to recover a first question if the reply is lost.
        Supply scoped storage for actions. Omit the question and pass action_id=result.action_id and action="approve" or action="reject" for a decision.
        Pass preview=False only for host-authorized immediate changes.
        Set approval_timeout_ms to a positive whole number of milliseconds per offer (default 15 minutes).
        """
        for name in options:
            if name not in _RunOptions.__annotations__:
                raise TypeError(f"Unexpected option: {name}")
        return _result(await self._run(question, thread_id=thread_id, context=context, storage=storage, **options))

    def stream(
        self,
        question: str,
        *,
        thread_id: str | None = None,
        context: Any = None,
        storage: ThreadStorage | None = None,
        **options: Unpack[_QuestionOptions[T]],
    ) -> StreamResult[T]:
        """Stream live turn events alongside the authoritative final result."""
        if not isinstance(question, str):
            raise TypeError("Expected a question")
        for name in options:
            if name not in _QuestionOptions.__annotations__:
                raise TypeError(f"Unexpected option: {name}")

        async def execute(observer: _StreamObserver) -> Result[T]:
            return _result(
                await self._run(
                    question,
                    thread_id=thread_id,
                    context=context,
                    storage=storage,
                    _observer=observer,
                    **options,
                )
            )

        return stream_turn(execute)

    async def _run(self, question=None, *, thread_id=None, context=None, storage=None, **options):
        if "action_id" in options or "action" in options:
            from ._turn import Turn

            if not self.actions or question is not None or thread_id is not None or len(options) != 2:
                raise TypeError("Expected one decision")
            action_id, action = options.get("action_id"), options.get("action")
            if type(action_id) is not str or type(action) is not str:
                raise TypeError("Expected an action_id and action")
            thread_id = Turn.action_thread(action_id, action)
            if not thread_id:
                raise TypeError("Expected a displayed action ID and approve or reject")
            return await self._request(thread_id, {"op": action, "actionId": action_id}, context, storage=storage)
        if not isinstance(question, str):
            raise TypeError("Expected a question")
        if "new_thread_id" in options:
            from ._turn import Turn

            if thread_id is not None:
                raise TypeError("Choose either thread_id or new_thread_id")
            if type(options["new_thread_id"]) is not str or not Turn.valid_thread_id(options["new_thread_id"]):
                raise TypeError("Expected a new thread UUID")
        if thread_id is not None or "new_thread_id" in options or self.actions or storage is not None:
            return await self._request(
                thread_id, {"op": "run", "question": question}, context, storage=storage, **options
            )
        return await self._drive(question, context, None, None, **options)

    async def handle(
        self,
        scope: Any,
        receive: Any,
        send: Any,
        *,
        context: Any = None,
        storage: ThreadStorage | None = None,
        approval_timeout_ms: int | None = None,
        preview: bool = True,
        token_budget: int | None = None,
        instructions: str | None = None,
        ephemeral: dict[str, Any] | None = None,
        time_zone: str | None = None,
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
            preview=preview,
            token_budget=token_budget,
            instructions=instructions,
            ephemeral=ephemeral,
            time_zone=time_zone,
        )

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
        preview=True,
        token_budget=None,
        output=None,
        files=(),
        instructions=None,
        ephemeral=None,
        time_zone=None,
        _observer=None,
    ):
        if self.model is None and (not opening or opening["op"] == "run"):
            raise TypeError("A model is required to run a question")
        if type(preview) is not bool:
            raise TypeError("Expected boolean preview")
        if opening is not None and not preview:
            opening["preview"] = False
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

        if not isinstance(files, Sequence) or isinstance(files, (str, bytes, bytearray)):
            raise TypeError("Expected a sequence of files")
        checked = []
        for file in files:
            if not isinstance(file, dict) or file.keys() - {"media_type", "data", "filename"}:
                raise TypeError("Expected a file with media_type, data and optional filename")
            if "filename" in file and (
                not isinstance(file["filename"], str) or not Turn.valid_filename(file["filename"])
            ):
                raise TypeError("Expected a filename")
            media = file.get("media_type")
            if not isinstance(media, str) or not isinstance(file.get("data"), bytes):
                raise TypeError("Expected a media type and file bytes")
            media = Turn.media_type(media)
            if not media:
                raise ValueError("Expected a file media type")
            checked.append({**file, "media_type": media})
        files = tuple(checked)
        question_bytes = len((question or "").encode())
        totals = Usage(0, 0, 0, 0)
        emitted = False

        def progress(stage, description=None):
            if _observer and _observer.on_progress:
                _observer.on_progress(stage, description)

        def reset():
            nonlocal emitted
            if not emitted:
                return
            emitted = False
            if _observer and _observer.on_reset:
                _observer.on_reset()

        disclosed_tools = set()

        def has_access():
            current = self._names(context)
            return current == opening["tools"] if opening else disclosed_tools.issubset(current)

        def _tool_progress(stage, tool_name=None):
            fn = self.tools.get(tool_name) if tool_name else None
            desc = ((fn.__doc__ or "").strip() or None) if fn is not None and fn._allowed(context) else None
            progress(stage, desc)

        def emit_text(delta):
            nonlocal emitted
            if not has_access():
                raise PermissionError("Access denied")
            emitted = True
            _observer.on_text(delta)

        async def infer(cmd, *args, **kwargs):
            internal = "compress" in cmd or "classify" in cmd
            attachments = () if internal else files
            if attachments and not Turn.accepts_files(
                isinstance(self.reviewer, ChoiceReviewer), bool(kwargs.get("tools")), "tools" not in kwargs
            ):
                raise _UnsupportedFiles
            if "tools" in kwargs and not internal:
                kwargs.update(options)

            def check_size():
                check_request(
                    [args, kwargs], question_bytes=question_bytes, total=totals.total_tokens, budget=token_budget
                )

            try:
                check_size()
            except Limit as error:
                if not omit_previous(kwargs["history"], error):
                    raise
                check_size()
            if "classify" not in cmd:
                progress("compress" if "compress" in cmd else "generate" if "tools" in kwargs else "review")
            if attachments:
                kwargs["files"] = tuple(file.copy() for file in attachments)
            model = self._tiers[cmd["tier"]] if "tier" in cmd else self.model
            use_stream = (
                _observer is not None
                and "tools" in kwargs
                and not internal
                and callable(getattr(model, "generate_stream", None))
            )
            provider = model if "tools" in kwargs else self.reviewer
            method = "generate_stream" if use_stream else "generate" if "tools" in kwargs else "review"
            if isinstance(provider, (ReviewAdapter, ChoiceReviewer)):
                method = "_" + method
            method = getattr(provider, method)
            start = time.perf_counter() if self._logger is not None else 0
            if self._logger is not None:
                name = cmd.get("proposal", {}).get("name")
                criteria = tuple(cmd.get("criteria", {}))
            try:
                if use_stream:
                    allow_text = bool(cmd.get("stream") and _observer.on_text and adapter is None and not attachments)
                    stream_observer = _StreamObserver(
                        on_tool=lambda name: _tool_progress("tool", name),
                        on_text=emit_text if allow_text else None,
                        on_reset=reset,
                    )
                    kwargs.update(allow_text=allow_text, observer=stream_observer)
                try:
                    response = await resolve(method(*args, **kwargs))
                except PreflightLimit as error:
                    # SDK adapters check the final serialized payload before calling the client.
                    if not isinstance(provider, (ReviewAdapter, ChoiceReviewer)) or not omit_previous(
                        kwargs["history"], error
                    ):
                        raise
                    response = await resolve(method(*args, **kwargs))
                value, tokens = response if isinstance(response, tuple) else (response, None)
            except Limit:
                raise
            except BaseException as error:
                if "compress" not in cmd or not isinstance(error, Exception):
                    record(totals, None)
                    raise
                value, tokens = _UNAVAILABLE, None
            count = record(totals, tokens)
            if self._logger is not None:
                if "generate" in cmd:
                    purpose = "compress" if "compress" in cmd else "classify" if "classify" in cmd else None
                    emit(
                        self._logger,
                        logging.DEBUG,
                        start,
                        "generate",
                        tokens=count,
                        purpose=purpose,
                        tier=cmd.get("tier"),
                    )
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
            return value

        fields = dict(instructions=instructions, ephemeral=ephemeral)
        guidance = {key: value for key, value in fields.items() if value is not None}
        operation = opening["op"] if opening else "run"
        zone = self._time_zone if time_zone is None else time_zone
        if operation == "run" and zone is not None:
            guidance["clock"] = _local_clock(zone)
        value = opening
        tiered = self._tiers is not None
        if operation == "run" and (self.reviewer is False or guidance or tiered or self._max_steps is not None):
            value = {
                "open": opening,
                "guidance": guidance,
                "tiered": tiered,
                "reviewEnabled": self.reviewer is not False,
            }
            if self._max_steps is not None:
                value["maxSteps"] = self._max_steps
        start = time.perf_counter() if self._logger is not None else 0
        try:
            result = await self._loop(
                question,
                context,
                value,
                save,
                infer,
                _tool_progress,
                reset,
                adapter,
                has_access,
                disclosed_tools,
                totals,
            )
        except _UnsupportedFiles:
            reset()
            result = _Stop("error")
        except Limit as error:
            reset()
            result = _Stop("limit", limit_reason=error.args[0])
        except BaseException:
            reset()
            emit(
                self._logger,
                logging.ERROR,
                start,
                "turn",
                operation=operation,
                failed=True,
                totalTokens=totals.total_tokens,
            )
            raise
        if self._logger is not None:
            finish(self._logger, start, operation, result, totals.total_tokens)
        return result

    async def _loop(
        self,
        question,
        context,
        value,
        save,
        infer,
        progress,
        reset,
        adapter,
        has_access,
        disclosed_tools,
        totals,
    ):
        from ._turn import Turn

        turn = Turn()
        output = None
        checked = None

        while True:
            if not has_access():
                raise PermissionError("Access denied")
            cmd = json.loads(turn.step(json.dumps(value, allow_nan=False)))
            if checked is not None and isinstance(value, dict) and "calls" in value:
                # JSON transport can round a large integer. Python equality alone accepts 2**64 == float(2**64).
                for key in ("proposal", "read", "preview", "prepare"):
                    if key in cmd and json.dumps(value["calls"][0], sort_keys=True) != json.dumps(
                        cmd[key], sort_keys=True
                    ):
                        return _Stop("error")
            if self._logger is not None and ("routing" in cmd or "compressionOutcome" in cmd):
                start = time.perf_counter()
                if "routing" in cmd:
                    emit(self._logger, logging.DEBUG, start, "routing", **cmd["routing"])
                if "compressionOutcome" in cmd:
                    emit(
                        self._logger,
                        logging.DEBUG,
                        start,
                        "compression",
                        compressionOutcome=cmd["compressionOutcome"],
                    )
            while "save" in cmd:
                claiming = "claim" in cmd
                committed, cancelled = await save(cmd["save"], claiming=claiming)
                if not committed:
                    reset()
                    return _Stop("thread_conflict")
                if not claiming:
                    if not has_access():
                        raise PermissionError("Access denied")
                    break
                # Settle the committed claim before disclosing any result.
                cancelled = cancelled or not has_access()
                cmd = json.loads(turn.step(json.dumps({"saved": True, "now": now(), "cancelled": cancelled})))
            history = cmd.get("dialogue")
            if "empty" in cmd:
                return None if history is None else _HistoryOnly(history=history, usage=totals)
            if "pending" in cmd:
                data = cmd["pending"]
                pending = _Pending(
                    usage=totals,
                    tool_id=data["toolId"],
                    summary=data["summary"],
                    changes=data["changes"],
                    warnings=data.get("warnings"),
                    expires_at=data["expiresAt"],
                    action_id=cmd["actionId"],
                )
                return pending if history is None else _RestoredPending(**vars(pending), history=history)
            if "prepare" in cmd:
                call = cmd["prepare"]
                args = checked if checked is not None else call["args"]
                _, commit = await self.actions[call["name"]]._prepare(args, context, False)
                value = {"prepared": True}
                continue
            if "preview" in cmd:
                call = cmd["preview"]
                progress("preview", call["name"])
                # Direct proposals and resumed approvals validate afresh in this turn.
                args = checked if checked is not None else call["args"]
                terms, commit = await observe(
                    self._logger, "preview", call["name"], self.actions[call["name"]]._prepare(args, context)
                )
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                write = {"action_id": cmd["actionId"]}
                if cmd["revision"] is not None:
                    write["revision"] = cmd["revision"]
                value = await observe(self._logger, "execute", cmd["execute"]["name"], commit(write))
                continue
            if "complete" in cmd:
                if "status" in cmd:
                    receipt = _Receipt(cmd["status"], cmd["complete"], action_id=cmd["actionId"], usage=totals)
                    return receipt if history is None else _RestoredReceipt(**vars(receipt), history=history)
                if history is not None:
                    return _RestoredReply(cmd["complete"], history=history, usage=totals)
                return _Completed(cmd["complete"] if adapter is None else output, usage=totals)
            if "stop" in cmd:
                reset()
                if cmd["stop"] == "outcome_unknown":
                    unknown = _Unknown(action_id=cmd["actionId"], usage=totals)
                    return unknown if history is None else _RestoredUnknown(**vars(unknown), history=history)
                return _Stop(cmd["stop"], cmd.get("limitReason"))
            if "read" in cmd:
                call = cmd["read"]
                progress("read", call["name"])
                fn = self.tools[call["name"]]
                same = checked is not None and _unchanged(
                    {key: getattr(checked, k) for k, key in fn._input_keys.items()}, call["args"]
                )
                result = await observe(self._logger, "read", call["name"], fn._invoke(checked, context))
                value = {"result": result, "readOK": same}
                continue
            if "compress" in cmd or "classify" in cmd:
                try:
                    value = await infer(
                        cmd, cmd.get("compress", question), tools={}, system=cmd["generate"], history=[]
                    )
                    if value is _UNAVAILABLE:
                        value = None
                    elif isinstance(value, dict) and "calls" not in value and isinstance(value.get("text"), str):
                        value = {"text": value["text"]}
                    else:
                        value = {"invalid": True}
                except Limit as error:
                    if "compress" not in cmd:
                        raise
                    value = {"skipped": error.args[0]}
                continue
            value, parsed = await self._model_step(cmd, question, context, infer, disclosed_tools)
            if "review" in cmd:
                continue
            checked = parsed
            if adapter:
                if value is None:
                    return _Stop("error")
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
                        return _Stop("error")

    async def _model_step(self, cmd, question, context, infer, disclosed_tools):
        if "screen" in cmd:
            question = cmd["screen"] + question
        history = cmd["history"]
        visible = dict(self._visible_tools(context))
        if any(row["call"]["name"] not in visible for row in history if "call" in row):
            raise PermissionError("Access denied")
        if "review" in cmd:
            from ._turn import Turn

            description = "Proposed answer"
            proposal = cmd["proposal"]
            if "name" in proposal:
                name = proposal["name"]
                if name not in visible:
                    raise PermissionError("Access denied")
                reads = [key for key in visible if key not in self.actions]
                facts = {"fields": cmd.get("fields"), "input": visible[name].inputs.model_json_schema(), "reads": []}
                if name in reads and len(reads) > 1:
                    for key in reads:
                        spec = self._spec(key, visible[key], facts["input"] if key == name else None)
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
        disclosed_tools.update(visible)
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
                for name, key in visible[call["name"]]._input_keys.items():
                    if key in call["args"] and _unchanged(getattr(parsed, name), call["args"][key]):
                        fields.append(key)
                return {"calls": [{"name": call["name"], "args": call["args"]}], "fields": fields}, parsed
            except (ValueError, TypeError, KeyError):
                return None, None
        return value, None

    async def _request(self, thread_id, operation, context, *, storage, approval=None, **controls):
        if storage is None:
            raise ValueError("A saved thread needs storage")
        if approval is None and (operation["op"] == "approve" or (controls.get("preview") is False and self.actions)):
            return await self._protected(thread_id, operation, context, storage, **controls)
        if thread_id is not None and (not isinstance(thread_id, str) or not thread_id.strip()):
            raise ValueError("Cannot reopen thread")
        fresh = thread_id is None
        if fresh:
            thread_id = controls.pop("new_thread_id", None) or str(uuid4())
        conversation = Conversation(storage, thread_id)
        saved = await conversation.load()

        async def save(value, *, claiming=False):
            if claiming:
                await asyncio.sleep(0)
                if approval.cancelled():
                    raise asyncio.CancelledError
                approval.claiming = True
            committed = await conversation.save(value)
            return committed, claiming and approval.cancelled()

        names = self._names(context)
        bindings = {}
        if operation["op"] == "run" and not controls.get("files") and controls.get("ephemeral") is None:
            bindings = {n: self.tools[n].id for n in names if n not in self.actions}
        if saved:
            for message in saved["messages"]:
                if "tools" in message and not all(self._compatible_read(t, bindings) for t in message["tools"]):
                    del message["tools"]
        opening = {
            "readBindings": bindings,
            **operation,
            "actions": {n: {"id": fn.id} for n, fn in self.actions.items() if n in names},
            "version": self.version,
            "now": now(),
            "nextId": str(uuid4()),
            "id": thread_id,
            "saved": saved,
            "budgeted": controls.get("token_budget") is not None,
            "fresh": fresh,
            "tools": names,
        }
        result = await self._drive(operation.get("question"), context, opening, save, **controls)
        return replace(result, thread_id=thread_id) if isinstance(result, _Result) and conversation.version else result

    def _compatible_read(self, entry, bindings):
        try:
            name = entry["name"]
            if name not in bindings or bindings[name] != entry.get("toolId"):
                return False
            fn = self.tools[name]
            parsed = fn.inputs.model_validate(deepcopy(entry["input"]))
            args = {key: getattr(parsed, k) for k, key in fn._input_keys.items()}
            output = fn.outputs.validate_json(json.dumps(entry["output"], allow_nan=False), strict=True)
            data = fn.outputs.dump_python(output, mode="json", by_alias=True)
            return _unchanged(args, entry["input"]) and _unchanged(data, entry["output"])
        except Exception:
            return False  # A changed schema must not prevent reopening the conversation.

    async def _protected(self, thread_id, operation, context, storage, **controls):
        # Deliver cancellation requested by a synchronous approval callback before dispatch.
        await asyncio.sleep(0)
        # Shield the claim and saves through the final receipt.
        caller = asyncio.current_task()
        baseline = caller.cancelling()
        approval = _Approval(lambda: caller.cancelling() > baseline)
        task = asyncio.create_task(
            self._request(thread_id, operation, context, storage=storage, approval=approval, **controls)
        )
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
