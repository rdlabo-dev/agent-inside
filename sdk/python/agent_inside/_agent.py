from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Sequence
from copy import deepcopy
from dataclasses import fields, is_dataclass, replace
from typing import Any, Unpack, overload
from uuid import uuid4

from pydantic import BaseModel, TypeAdapter, ValidationError
from typing_extensions import TypeVar

from ._callbacks import ChatAdapter, _IncompleteResponse, resolve, tool_description
from ._limits import Limit, PreflightLimit, check_request, compact_json, omit_optional, record, usage
from ._log import emit, finish, observe
from ._plugins import TurnHooks, bind_plugins, model_history, narrow
from ._storage import Conversation
from ._stream import stream_turn
from ._types import (
    AgentPlugin,
    AsyncAgentPlugin,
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
    _TypedRestored,
    _TypedRestoredReply,
    _Unknown,
)
from ._validation import (
    _ModelInputSchema,
    _ModelSchema,
    _ProposalOverflow,
    answer_issues,
    dump_result,
    input_issue,
    output_checks,
    validate_arguments,
    validate_output,
)

T = TypeVar("T", default=str)


def _unwrap(schema):
    schema = schema or {}
    while schema.get("schema") and schema.get("type") != "model" and not schema.get("serialization"):
        schema = schema["schema"]
    # A serializer can replace a set with an ordered array.
    return {} if schema.get("serialization") else schema


def _plain_set(schema):
    return _unwrap(schema).get("type") in ("set", "frozenset")


def _unchanged(value, raw, typed=None, *, by_alias=False, schema=None):
    schema = _unwrap(schema)
    # Never invoke equality on a validator's arbitrary Python objects.
    if type(value) is not type(raw):
        return False
    if type(raw) is list:
        if len(value) != len(raw):
            return False
        if isinstance(typed, (set, frozenset)):
            # A different worker can serialize the same set in a different order.
            def members(items):
                return sorted(json.dumps(item, sort_keys=True) for item in items)

            return members(raw) == members(value)
        items = typed if type(typed) in (list, tuple) and len(typed) == len(raw) else None
        children = schema.get("items_schema")
        if not isinstance(children, list):
            children = [children] * len(value)
        elif len(children) != len(value):
            children = children * len(value) if len(children) == 1 else [None] * len(value)
        return all(
            _unchanged(v, raw[i], items[i] if items is not None else None, by_alias=by_alias, schema=children[i])
            for i, v in enumerate(value)
        )
    if type(raw) is dict:
        children = {}
        if isinstance(typed, BaseModel):
            model = type(typed)
            inner = _unwrap(schema.get("schema"))
            fields_by_name = inner["fields"] if inner.get("type") == "model-fields" else {}
            aliases = by_alias or model.model_config.get("serialize_by_alias")
            record = {}
            computed = {
                field.alias if aliases and field.alias is not None else name
                for name, field in model.model_computed_fields.items()
            }
            for name, field in model.model_fields.items():
                if field.exclude:
                    continue
                key = field.serialization_alias if aliases and field.serialization_alias is not None else name
                # Ambiguous aliases cannot prove an array is an unordered set.
                children[key] = None if key in computed else fields_by_name.get(name)
                ambiguous = key in record or (key == "" and not _plain_set(children[key]))
                record[key] = None if ambiguous else vars(typed).get(name)
            typed = record
        elif is_dataclass(typed) and not isinstance(typed, type):
            typed = {f.name: getattr(typed, f.name) for f in fields(typed)}
        elif type(typed) is dict and _plain_set(schema.get("values_schema")) and all(type(k) is int for k in typed):
            # JSON stores integer keys as strings. Only align the type hints for comparison.
            typed = {str(k): item for k, item in typed.items()}
        record = typed if type(typed) is dict else {}
        return (
            len(value) == len(raw)
            and all(type(k) is str for k in value)
            and all(
                k in value
                and _unchanged(
                    value[k], r, record.get(k), by_alias=by_alias, schema=children.get(k, schema.get("values_schema"))
                )
                for k, r in raw.items()
            )
        )
    return raw is None or (type(raw) in (bool, int, float, str) and value == raw)


def _json_number(token):
    # JSON number schemas can serialize the same value as 12 or 12.0.
    value = float(token)
    return int(value) if value.is_integer() else value


def _output_schema(fn):
    return fn.outputs.json_schema(mode="serialization", schema_generator=_ModelSchema)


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


def _standalone(action, version, logger, *, direct=False):
    agent = Agent(_STANDALONE, tools=[action], version=version, logger=logger)
    agent._direct = direct
    return agent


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


def _bind_options(options, allowed):
    for name in options:
        if name not in allowed.__annotations__:
            raise TypeError(f"Unexpected option: {name}")
    # Bind screen data and files before scheduling a stream or loading a thread. File bytes are immutable.
    if "ephemeral" in options:
        options["ephemeral"] = deepcopy(options["ephemeral"])
    files = options.get("files")
    if isinstance(files, Sequence) and not isinstance(files, (str, bytes, bytearray)):
        options["files"] = tuple(dict(file) if isinstance(file, dict) else file for file in files)


class Agent:
    """Create a chat agent with a model and optional tools.

    With routine, reasoning and advanced models, pass router to classify each question
    with a separate model. By default the routine model handles classification.
    Only register trusted plugins. They can inspect the question, public tool
    definitions and all authorized public reads from the current turn.
    """

    def __init__(
        self,
        model: object,
        *,
        router: object | None = None,
        limits: _AgentLimits | None = None,
        time_zone: str | None = None,
        tools: _Tools = (),
        plugins: Sequence[AgentPlugin | AsyncAgentPlugin] = (),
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
        self._version = version
        self._tiers = None
        if isinstance(model, dict) and not hasattr(model, "generate"):
            if not all(
                callable(getattr(model.get(key), "generate", None)) for key in ("routine", "reasoning", "advanced")
            ):
                raise TypeError("Expected routine, reasoning and advanced models")
            self._tiers = model.copy()
            model = self._tiers["routine"]
        self._model = model
        self._direct = False
        if router is not None and (self._tiers is None or not callable(getattr(router, "generate", None))):
            raise TypeError("Expected a router model with routine, reasoning and advanced models")
        self._router = router
        from ._turn import Turn

        self._plugins = bind_plugins(plugins)
        self._tools = {}
        self._actions = {}
        facts = []
        ids = set()
        for fn in tools:
            if fn.id is not None:
                if fn.id in ids:
                    raise ValueError(f"Duplicate tool id: {fn.id}")
                ids.add(fn.id)
            # Standalone receipts are scoped by tool ID, independent of the local function name.
            name = fn.id if model is None else fn.__name__
            self._tools[name] = fn
            fact = {"name": name}
            if model is not None:
                fact["description"] = tool_description(fn)
            if hasattr(fn, "_prepare"):
                if fn._prepare is None:
                    raise TypeError("Declare both revision and action_id as keyword-only parameters or omit both")
                self._actions[name] = fn
                fact["action"] = True
            facts.append(fact)
        catalog = Turn.catalog(json.dumps(facts))
        if not catalog:
            raise ValueError("Duplicate tool name")
        self._catalog = {entry["name"]: entry for entry in json.loads(catalog)}
        if self._actions and (not isinstance(version, str) or not version.strip()):
            raise ValueError("Actions need a version")

    def _spec(self, name, fn):
        entry = self._catalog[name]
        inputs = fn.inputs.model_json_schema(schema_generator=_ModelInputSchema)
        if inputs.get("title") == name:
            del inputs["title"]
        spec = {"description": entry["description"], "inputSchema": inputs}
        if name not in self._actions:
            spec["outputSchema"] = _output_schema(fn)
        return spec

    @overload
    async def restore(
        self, thread_id: str, *, context: Any = None, storage: ThreadStorage, output: type[T]
    ) -> _TypedRestored[T]: ...
    @overload
    async def restore(
        self, thread_id: str, *, context: Any = None, storage: ThreadStorage, output: None = None
    ) -> Restored: ...
    async def restore(
        self, thread_id: str, *, context: Any = None, storage: ThreadStorage, output: type[T] | None = None
    ) -> Restored | _TypedRestored[T]:
        """Read saved messages and the latest result without calling the model or executing a tool.

        Pass output to validate a saved structured answer. By default, completed replies return text.
        """
        return _result(await self._restore(thread_id, context=context, storage=storage, output=output))

    async def _restore(self, thread_id, *, context, storage, output=None):
        if not thread_id:
            raise ValueError("Expected a thread ID")
        return await self._request(
            thread_id,
            {"op": "restore", "conversation": self._model is not None, "structured": output is not None},
            context,
            storage=storage,
            output=output,
        )

    async def _propose(self, args, *, context, storage, preview=True, approval_timeout_ms=None):
        return _result(
            await self._request(
                None,
                {"op": "propose", "proposal": {"name": next(iter(self._actions)), "args": deepcopy(args)}},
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
        _bind_options(options, _RunOptions)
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
        _bind_options(options, _QuestionOptions)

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

            if not self._actions or question is not None or thread_id is not None or len(options) != 2:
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
        if thread_id is not None or "new_thread_id" in options or self._actions or storage is not None:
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
            ephemeral=deepcopy(ephemeral),
            time_zone=time_zone,
        )

    def _visible_tools(self, context):
        return ((name, fn) for name, fn in self._tools.items() if fn._allowed(context))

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
        if self._model is None and (not opening or opening["op"] == "run"):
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

        if not isinstance(files, tuple):
            raise TypeError("Expected a sequence of files")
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
            file["media_type"] = media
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

        def has_access(current=None):
            if current is None:
                current = self._names(context)
            return current == opening["tools"] if opening else disclosed_tools.issubset(current)

        def _tool_progress(stage, tool_name=None):
            fn = self._tools.get(tool_name) if tool_name else None
            desc = ((fn.__doc__ or "").strip() or None) if fn is not None and fn._allowed(context) else None
            progress(stage, desc)

        def emit_text(delta):
            nonlocal emitted
            if not has_access():
                raise PermissionError("Access denied")
            emitted = True
            _observer.on_text(delta)

        async def infer(cmd, tools, visible=None, hooks=None):
            purpose = "compress" if "compress" in cmd else "classify" if "classify" in cmd else None
            prompt = cmd.get("compress", question)
            history = cmd["history"]
            alternate = measured = hints = None
            kwargs = dict(tools=tools, system=cmd.get("hintedGenerate", cmd["generate"]), history=history)

            def shrink(error):
                nonlocal prompt
                nonlocal history, alternate, measured, hints

                if error.args == ("request_size",) and (prompt is not original or kwargs["history"] is not history):
                    hints = prompt, history, kwargs["history"]
                    prompt, kwargs["history"] = original, history
                    return True
                if error.args == ("request_size",) and alternate is not None:
                    # A projection can either rescue an oversized request or make
                    # it too large. Compare actual adapter payloads before omissions.
                    if measured is None:
                        measured = error.size
                        history, alternate = alternate, history
                        kwargs["history"] = history
                        return True
                    if measured < error.size:
                        kwargs["history"] = history = alternate
                    alternate = None
                if not omit_optional(
                    kwargs, error, question_bytes, kwargs["tools"] if adapted else None, cmd["generate"]
                ):
                    return False
                # Retry the saved hints once per smaller base request. Notes
                # belong only to the view they were originally attached to.
                if hints:
                    prompt, view, annotated = hints
                    if history is view:
                        kwargs["history"] = annotated
                    hints = None
                return True

            if purpose is None:
                if "screen" in cmd:
                    prompt = cmd["screen"] + question
                kwargs.update(deepcopy(options))
            tier = cmd.get("tier")
            if purpose == "classify" and self._router is not None:
                model = self._router
                tier = None
            else:
                model = self._tiers[tier] if tier else self._model
            adapted = isinstance(model, ChatAdapter)
            original = prompt
            limits = dict(question_bytes=question_bytes, total=totals.total_tokens, budget=token_budget)
            if _observer is not None and purpose != "classify":
                limits["on_ready"] = lambda: progress(purpose or "generate")
            if hooks and not Turn.limit_reason(question_bytes, 0, totals.total_tokens, token_budget):

                def ready():
                    hooks.check()
                    progress("generate")

                limits["on_ready"] = ready
                changes = await hooks.before_generate(cmd, tools)
                if "answer" in changes:
                    # Rejecting a shortcut leaves this request and its tool selection intact.
                    hooks.check()
                    candidate = {"text": changes.pop("answer")}
                    decision = await hooks.review(candidate, visible) if "afterGenerate" in hooks.callbacks else {}
                    if "retry" not in decision:
                        hooks.direct = True
                        return candidate
                narrow(kwargs, visible, changes)
                if text := changes.get("context"):
                    prompt = f"Context:\n{text}\n\n{original}"
                history, alternate, kwargs["history"] = model_history(history, changes, adapted)

            if adapted:
                # Check size and budget together once the provider payload is ready.
                if hooks:
                    kwargs["tools"] = deepcopy(kwargs["tools"])
                kwargs["_limits"] = limits
            else:
                # Custom models receive mutable dictionaries. Keep the original
                # evidence intact for validation and later hooks.
                kwargs["tools"] = deepcopy(kwargs["tools"])
                while True:
                    try:
                        check_request([[prompt], kwargs], **limits)
                        break
                    except PreflightLimit as error:
                        if not shrink(error):
                            raise
                if hooks:
                    kwargs["history"] = deepcopy(kwargs["history"])
            if purpose is None and files:
                kwargs["files"] = tuple(file.copy() for file in files)
            if adapted and _observer is not None and purpose is None:
                method = model._generate_stream
                allow_text = bool(
                    cmd.get("stream") and _observer.on_text and not (hooks and "afterGenerate" in hooks.callbacks)
                )
                stream_observer = _StreamObserver(
                    on_tool=lambda name: _tool_progress("tool", name),
                    on_text=emit_text if allow_text else None,
                    on_reset=reset,
                )
                kwargs.update(allow_text=allow_text, observer=stream_observer)
            else:
                method = model._generate if adapted else model.generate
            if not has_access():
                raise PermissionError("Access denied")
            start = time.perf_counter() if self._logger is not None else 0
            try:
                while True:
                    try:
                        response = await resolve(method(prompt, **kwargs))
                        break
                    except PreflightLimit as error:
                        if not adapted or not shrink(error):
                            raise
                        if not has_access():
                            raise PermissionError("Access denied")
                value, tokens = response if isinstance(response, tuple) else (response, None)
            except Limit:
                raise
            except _IncompleteResponse as error:
                if purpose is None:
                    record(totals, error.usage)
                    raise
                value, tokens = None, error.usage
            except BaseException as error:
                if purpose != "compress" or not isinstance(error, Exception):
                    record(totals, None)
                    raise
                value, tokens = _UNAVAILABLE, None
            count, invalid = record(totals, tokens)
            if self._logger is not None:
                emit(self._logger, logging.DEBUG, start, "generate", tokens=count, purpose=purpose, tier=tier)
            if token_budget is not None and invalid:
                raise Limit("token_budget")
            return value

        fields = dict(instructions=instructions, ephemeral=ephemeral)
        guidance = {key: value for key, value in fields.items() if value is not None}
        operation = opening["op"] if opening else "run"
        zone = self._time_zone if time_zone is None else time_zone
        if operation == "run" and zone is not None:
            guidance["clock"] = _local_clock(zone)
        value = opening
        tiered = self._tiers is not None
        if operation == "run" and (guidance or tiered or self._max_steps is not None or files or adapter):
            value = {
                "open": opening,
                "guidance": guidance,
                "tiered": tiered,
                "hasFiles": bool(files),
                "structured": adapter is not None,
            }
            if self._max_steps is not None:
                value["maxSteps"] = self._max_steps
        start = time.perf_counter() if self._logger is not None else 0
        hooks = None
        try:
            turn = Turn()
            if self._plugins and question is not None:
                hooks = TurnHooks(
                    self._plugins, turn, question, has_access, lambda name: _output_schema(self._tools[name])
                )
            result = await self._loop(
                turn,
                hooks,
                context,
                value,
                save,
                infer,
                _tool_progress,
                reset,
                lambda text: emit_text(text) if _observer and _observer.on_text else None,
                adapter,
                json.dumps(options["output"]) if adapter else None,
                has_access,
                disclosed_tools,
                totals,
            )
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
                reviewFailures=hooks.review_failures if hooks and hooks.review_failures else None,
            )
            raise
        if self._logger is not None:
            finish(self._logger, start, operation, result, totals.total_tokens, hooks.review_failures if hooks else 0)
        return result

    async def _loop(
        self,
        turn,
        hooks,
        context,
        value,
        save,
        infer,
        progress,
        reset,
        deliver,
        adapter,
        answer_schema,
        has_access,
        disclosed_tools,
        totals,
    ):
        from ._turn import Turn

        output = None
        proposed = []
        unverified = []

        while True:
            if not has_access():
                raise PermissionError("Access denied")
            cmd = json.loads(turn.step(json.dumps(value, allow_nan=False)))
            checked = spec = None
            call = cmd.get("read") or cmd.get("preview") or cmd.get("prepare")
            if proposed and call:
                original, checked, spec = proposed[cmd.get("callIndex", 0)]
                # JSON transport can round large integers. Check the same proposal by position.
                if json.dumps(original, sort_keys=True) != json.dumps(call, sort_keys=True):
                    return _Stop("error")
            if unverified and "history" in cmd:
                for result, entry in zip(unverified, cmd["history"][-len(unverified) :], strict=True):
                    if not _unchanged(result, entry["result"]):
                        return _Stop("error")
                unverified.clear()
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
                committed, approval = await save(cmd["save"], claiming=claiming)
                if not committed:
                    reset()
                    return _Stop("thread_conflict")
                if not claiming:
                    if not has_access():
                        raise PermissionError("Access denied")
                    break
                # The access check can cancel the caller or the shielded task itself.
                allowed = not approval.cancelled() and has_access()
                cancelled = not allowed or approval.cancelled()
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
                _, commit = await self._actions[call["name"]]._prepare(args, context, False)
                value = {"prepared": True}
                continue
            if "preview" in cmd:
                call = cmd["preview"]
                progress("preview", call["name"])
                action = self._actions[call["name"]]
                args = checked
                if args is None:
                    # Proposals from outside chat and resumed approvals validate afresh.
                    args = validate_arguments(action.inputs, call["args"], direct=self._direct, proposal=True)
                terms, commit = await observe(self._logger, "preview", call["name"], action._prepare(args, context))
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                write = {"action_id": cmd["actionId"]}
                if cmd["revision"] is not None:
                    write["revision"] = cmd["revision"]
                value = await observe(
                    self._logger, "execute", cmd["execute"]["name"], commit(write, approval.cancelled)
                )
                continue
            if "complete" in cmd:
                if "status" in cmd:
                    receipt = _Receipt(cmd["status"], cmd["complete"], action_id=cmd["actionId"], usage=totals)
                    return receipt if history is None else _RestoredReceipt(**vars(receipt), history=history)
                if history is not None:
                    raw = cmd["complete"]
                    if adapter is None:
                        return _RestoredReply(raw, history=history, usage=totals)
                    # Saved JSON already contains the validated output. Reject a second transformation.
                    if not Turn.valid_app_json(raw):
                        return _Stop("thread_conflict")
                    try:
                        restored = validate_output(adapter, raw, by_name=True)
                        saved = json.loads(raw, parse_float=_json_number)
                        actual = json.loads(dump_result(adapter, restored), parse_float=_json_number)
                        if not _unchanged(actual, saved, restored, schema=adapter.core_schema):
                            return _Stop("thread_conflict")
                    except (TypeError, ValueError, RecursionError):
                        return _Stop("thread_conflict")
                    if not has_access():
                        raise PermissionError("Access denied")
                    return _TypedRestoredReply(restored, history=history, usage=totals)
                if hooks and adapter is None and (hooks.direct or "afterGenerate" in hooks.callbacks):
                    hooks.check()
                    deliver(cmd["complete"])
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
                fn = self._tools[call["name"]]
                same = checked is not None and _unchanged(
                    {key: getattr(checked, k) for k, key in fn._input_keys.items()}, call["args"]
                )
                result = await observe(self._logger, "read", call["name"], fn._invoke(checked, context))
                value = {"result": result, "readOK": same}
                if spec is not None and "outputSchema" in spec:
                    value["outputSchema"] = compact_json(spec["outputSchema"])
                if hooks:
                    hooks.read_specs.append(spec)
                    hooks.fresh = hooks.batch_allowed
                unverified.append(result)
                continue
            if "compress" in cmd or "classify" in cmd:
                try:
                    value = await infer(cmd, {})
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
            # A new generation supersedes the draft the turn declined.
            reset()
            visible = dict(self._visible_tools(context))
            if not has_access(list(visible)):
                raise PermissionError("Access denied")
            if cmd.get("answerOnly"):
                visible.clear()
            disclosed_tools.update(visible)
            specs = {name: self._spec(name, fn) for name, fn in visible.items()}
            response = await infer(cmd, specs, visible, hooks)

            if hooks and ("validation" in hooks.callbacks or "afterGenerate" in hooks.callbacks):
                # A provider can retain its arguments. Detach the batch before a
                # repair or review yields to another task, including later siblings.
                if isinstance(response, dict) and "calls" in response:
                    try:
                        calls = response["calls"]
                        if len(compact_json(calls).encode()) > Turn.body_limit():
                            raise Limit("request_size")
                        # JSON round-tripping can stringify or merge invalid argument keys.
                        response = {"calls": deepcopy(calls)}
                    except (TypeError, ValueError, RecursionError):
                        return _Stop("error")
            value, proposed = self._validate_calls(response, visible, specs)
            if hooks and "validation" in hooks.callbacks and isinstance(response, dict) and "calls" in response:
                while isinstance(value, dict) and "invalidCall" in value:
                    invalid = value["invalidCall"]
                    name = invalid["name"]
                    args = response["calls"][len(proposed)]["args"]
                    decision = await hooks.validation(name, args, invalid)

                    if "args" in decision and name not in self._actions:
                        args = decision["args"]
                        fn = visible[name]
                        try:
                            parsed = validate_arguments(fn.inputs, args, proposal=True)
                            same = _unchanged({key: getattr(parsed, k) for k, key in fn._input_keys.items()}, args)
                        except (TypeError, ValueError, OverflowError):
                            same = False
                        if same:
                            # Continue with the next sibling. Never repair the same position twice.
                            proposed.append(({"name": name, "args": args}, parsed, specs[name]))
                            value, proposed = self._validate_calls(response, visible, specs, proposed)
                            continue
                    if "feedback" in decision:
                        value["pluginFeedback"] = decision["feedback"]
                    break
            if isinstance(value, _Stop):
                reset()
                return value
            if hooks and not hooks.direct and "afterGenerate" in hooks.callbacks:
                decision = await hooks.review(value, visible)
                if "retry" in decision:
                    value, proposed = {"pluginRetry": decision["retry"]["feedback"]}, []
                    continue
            if hooks and proposed:
                hooks.batch_allowed = not any(call["name"] in self._actions for call, _, _ in proposed)
            if adapter and value is not None and "text" in value:
                raw = value["text"]
                try:
                    if not isinstance(raw, str) or not Turn.valid_model_json(raw):
                        value = {"invalidOutput": True}
                        continue
                    validator, wire_locations = output_checks(adapter)
                    try:
                        output = validator.validate_json(raw, strict=True)
                    except ValidationError as error:
                        value = {"invalidOutput": True}
                        if wire_locations and (issues := answer_issues(error)):
                            value.update(raw=raw, schema=answer_schema, issues=issues)
                        continue
                    value = {"text": dump_result(adapter, output)}
                except (ValidationError, UnicodeEncodeError):
                    value = {"invalidOutput": True}
                except (TypeError, ValueError):
                    return _Stop("error")

    def _validate_calls(self, value, visible, specs, proposed=None):
        if isinstance(value, dict) and "calls" in value:
            proposed = proposed or []
            calls = [call for call, _, _ in proposed]
            try:
                requested = []
                for call in value["calls"]:
                    name = str.__str__(call["name"])
                    requested.append((name, call["args"], visible[name]))
            except (TypeError, KeyError):
                return None, []
            for name, args, fn in requested[len(proposed) :]:
                try:
                    parsed = validate_arguments(fn.inputs, args, proposal=True)
                except _ProposalOverflow:
                    return _Stop("error"), []
                except ValidationError as error:
                    issue = input_issue(fn.inputs, error)
                    if issue is None:
                        return None, []
                    if issue:
                        issue.update(args=args, schema=specs[name]["inputSchema"])
                    return {"invalidCall": {"name": name, **issue}}, proposed
                except ValueError:
                    return None, []
                calls.append({"name": name, "args": args})
                proposed.append((calls[-1], parsed, specs[name]))
            return {"calls": calls}, proposed

        # Internal retry and repair receipts can only come from the host.
        if isinstance(value, dict):
            value = {k: v for k, v in value.items() if k not in ("pluginRetry", "pluginFeedback")}
        return value, []

    async def _request(self, thread_id, operation, context, *, storage, approval=None, **controls):
        from ._turn import Turn

        if storage is None:
            raise ValueError("A saved thread needs storage")
        if approval is None and (operation["op"] == "approve" or (controls.get("preview") is False and self._actions)):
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
            elif approval and approval.claiming and asyncio.current_task().cancelling():
                # Drain a synchronous cancellation before receipt storage can suspend.
                try:
                    await asyncio.sleep(0)
                except asyncio.CancelledError:
                    await conversation.save(value)
                    raise
            return await conversation.save(value), approval

        names = self._names(context)
        bindings = {}
        if Turn.use_read_history(operation["op"], bool(controls.get("files")), controls.get("ephemeral") is not None):
            bindings = {n: self._tools[n].id for n in names if n not in self._actions}
        if saved and isinstance(saved["messages"], list):
            for message in saved["messages"]:
                entries = message.pop("tools", None)
                if entries is not None and all(self._compatible_read(t, bindings) for t in entries):
                    # The enclosing thread must not reduce a result's JSON nesting limit.
                    message["tools"] = [json.dumps(t, allow_nan=False, separators=(",", ":")) for t in entries]
        opening = {
            "readBindings": bindings,
            **operation,
            "actions": {n: {"id": fn.id} for n, fn in self._actions.items() if n in names},
            "version": self._version,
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
            fn = self._tools[name]
            parsed = validate_arguments(fn.inputs, entry["input"])
            args = {key: getattr(parsed, k) for k, key in fn._input_keys.items()}
            if not _unchanged(args, entry["input"]):
                return False
            saved = entry["output"]
            if fn._output_names and isinstance(saved, dict):
                # Model fields were saved with their serialization aliases.
                saved = {fn._output_names.get(key, key): value for key, value in saved.items()}
            output = fn._output_validator.validate_json(json.dumps(saved, allow_nan=False), strict=True)
            data = json.loads(dump_result(fn.outputs, output, by_alias=True))
            return _unchanged(data, entry["output"], output, by_alias=True, schema=fn.outputs.core_schema)
        except Exception:
            return False  # A changed schema must not prevent reopening the conversation.

    async def _protected(self, thread_id, operation, context, storage, **controls):
        # Deliver cancellation requested by a synchronous approval callback before dispatch.
        await asyncio.sleep(0)
        # Shield the claim and saves through the final receipt.
        caller = asyncio.current_task()
        baseline = caller.cancelling()
        approval = _Approval(lambda: caller.cancelling() > baseline or asyncio.current_task().cancelling() > 0)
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
