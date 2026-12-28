import json
import logging
import math
from collections.abc import Callable
from copy import deepcopy
from dataclasses import is_dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from enum import Enum
from functools import wraps
from inspect import Parameter, isawaitable, signature
from typing import Any, get_type_hints, overload
from uuid import UUID

from pydantic import BaseModel, ConfigDict, TypeAdapter, create_model

from ._agent import _standalone
from ._callbacks import resolve
from ._log import direct_call, observe
from ._types import _ActionDecorator, _Enabled, _ReadDecorator
from ._validation import dump_result, output_validator, validate_arguments


def _canonical(value, *, raw=False):
    """Snapshot managed inputs for preview and execution."""
    if not raw and (
        type(value) in (date, datetime, time, timedelta, UUID) or (type(value) is Decimal and value.is_finite())
    ):
        return value
    if not raw and isinstance(value, Enum):
        return value
    if not raw and type(value) in (tuple, set, frozenset):
        return type(value)(_canonical(item) for item in value)
    if not raw and (isinstance(value, BaseModel) or (is_dataclass(value) and not isinstance(value, type))):
        # Managed calls persist the original JSON and reconstruct the validated model on approval.
        return deepcopy(value)
    if type(value) is float and not math.isfinite(value):
        raise TypeError("Expected finite JSON input")
    if type(value) is dict:
        if all(type(key) is str for key in value):
            return {key: _canonical(value[key], raw=raw) for key in sorted(value)}
        if not raw:
            return {_canonical(key): _canonical(item) for key, item in value.items()}
    if type(value) is list:
        return [_canonical(item, raw=raw) for item in value]
    if value is None or type(value) in (str, int, float, bool):
        return value
    raise TypeError("Expected JSON input with string keys")


def _receipt_fields(schema, public):
    # Pydantic filters by source name, then applies serialization aliases.
    if schema["type"] in ("model", "dataclass"):
        schema = schema["schema"]
    if schema["type"] == "dict":
        return public
    if schema["type"] not in ("model-fields", "dataclass-args", "typed-dict"):
        # Let the serializer expose all names for other forms (e.g. unions).
        return None
    fields = schema["fields"]
    items = fields.items() if isinstance(fields, dict) else ((field["name"], field) for field in fields)
    include = public.copy()
    include.update(name for name, field in items if field.get("serialization_alias") in public)
    include.update(
        field["property_name"] for field in schema.get("computed_fields", ()) if field.get("alias") in public
    )
    return include


def _receipt(adapter, output):
    from ._turn import Turn

    # Select public fields before serialization. An unused field can be deep
    # or binary even when the app has already completed the write.
    public = {"status", "text"}
    include = _receipt_fields(adapter.core_schema, public)
    try:
        text = adapter.dump_json(output, include=include, by_alias=True).decode()
        # Ambiguous aliases cannot supply a public message. The write still succeeded.
        data = json.loads(text) if Turn.valid_app_json(text) else None
    except (ValueError, RecursionError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {key: data[key] for key in public if isinstance(data.get(key), str)}


class VersionConflictError(Exception):
    """Raise before writing when the approved revision is stale. Managed actions report not_executed."""


@overload
def tool(
    *,
    id: str | None = None,
    enabled: _Enabled = None,
    preview: None = None,
) -> _ReadDecorator: ...
@overload
def tool(
    *,
    id: str,
    enabled: _Enabled = None,
    preview: Callable[..., Any],
) -> _ActionDecorator: ...
def tool(*, id=None, enabled=None, preview=None):
    """Wrap a read or change. Chat and MCP require a nonblank docstring. Changes request approval by default. Only pass preview=False for host-authorized immediate writes."""
    if preview is not None and not callable(preview):
        raise TypeError("Expected a preview function")
    if (preview is not None or id is not None) and (not isinstance(id, str) or not id or id.strip() != id):
        raise TypeError("Expected a tool id")

    def decorate(fn):
        hints = get_type_hints(fn, include_extras=True)
        if "return" not in hints:
            raise TypeError(f"{fn.__name__} needs a return annotation for its output schema")
        fields = {}
        sig = signature(fn)
        params = sig.parameters
        injected = {"context", "revision", "action_id"} if preview is not None else {"context"}
        for name, param in params.items():
            if preview is not None and name in {
                "preview",
                "storage",
                "hash",
                "expected_version",
                "version",
                "approval_timeout_ms",
                "action",
                "approve",
                "reject",
            }:
                raise TypeError(f"Reserved action parameter: {name}")
            if name in injected:
                if param.kind != Parameter.KEYWORD_ONLY:
                    raise TypeError(f"{name} must be keyword-only")
                continue
            if param.kind not in (Parameter.POSITIONAL_OR_KEYWORD, Parameter.KEYWORD_ONLY):
                raise TypeError("Expected named arguments")
            if name not in hints:
                raise TypeError(f"Missing type annotation for {name}")
            fields[name] = hints[name] if param.default is Parameter.empty else (hints[name], param.default)
        inputs = create_model(
            fn.__name__, __config__=ConfigDict(strict=True, extra="forbid", validate_default=True), **fields
        )
        # Persist the original JSON under the names advertised to the caller.
        # Validation can transform values, so dumping the validated object is not reversible.
        input_keys = {}
        for name, field in inputs.model_fields.items():
            key = name if field.validation_alias is None else field.validation_alias
            if not isinstance(key, str) or not key.strip() or key in input_keys.values():
                raise TypeError(f"{fn.__name__} needs a unique string input alias for {name}")
            input_keys[name] = key
        result_type = hints["return"]
        outputs = TypeAdapter(result_type)
        validator = output_validator(outputs) if preview is None else outputs
        output_names = {}
        if isinstance(result_type, type) and issubclass(result_type, BaseModel):
            for name, field in result_type.model_fields.items():
                saved = name if field.serialization_alias is None else field.serialization_alias
                accepted = name if field.validation_alias is None else field.validation_alias
                if isinstance(accepted, str) and accepted != saved:
                    output_names[saved] = accepted

        def allowed(context):
            return enabled is None or (enabled(context) if callable(enabled) else enabled) is True

        def authorize(context):
            if not allowed(context):
                raise PermissionError("Access denied")

        def wire(output, context):
            data = json.loads(dump_result(outputs, output, by_alias=True))
            authorize(context)
            return data

        def validate(value, context):
            authorize(context)
            output = validator.validate_python(value, strict=True)
            authorize(context)
            return output

        async def finish(value, context):
            return validate(await value, context)

        def direct_context(kwargs):
            default = params["context"].default if "context" in params else None
            if default is Parameter.empty and "context" not in kwargs:
                raise TypeError("Missing required context")
            return kwargs.pop("context", default)

        def bind(args, kwargs):
            # Bind function parameters once, separately from the names inside records.
            bound = sig.bind_partial(*args, **kwargs)
            return {input_keys[key]: value for key, value in bound.arguments.items()}

        def arguments(args, *, direct=False):
            data = args if isinstance(args, inputs) else validate_arguments(inputs, args, direct=direct)
            return {name: getattr(data, name) for name in fields}

        def execute(values, context):
            if "context" in params:
                values["context"] = context
            authorize(context)
            value = fn(**values)
            return finish(value, context) if isawaitable(value) else validate(value, context)

        def register(handler):
            handler.id = id
            handler.enabled = enabled
            handler._allowed = allowed
            handler.inputs = inputs
            handler._input_keys = input_keys
            handler._output_names = output_names
            handler.outputs = outputs
            return handler

        if preview is not None:
            requires_approval = any(
                name in params and params[name].default is Parameter.empty for name in ("revision", "action_id")
            )

            async def prepare(args, context, show=True):
                values = _canonical(arguments(args))
                authorize(context)
                if not show and requires_approval:
                    raise TypeError("This action requires an approved revision and action_id")
                terms = await resolve(preview(**deepcopy(values), context=context)) if show else None

                async def commit(write, cancelled):
                    authorize(context)
                    if cancelled():
                        return {"status": "not_executed"}
                    if "context" in params:
                        values["context"] = context
                    if "revision" in params:
                        values.update(write)
                    try:
                        result = await resolve(fn(**values))
                    except VersionConflictError:
                        return {"status": "not_executed"}
                    output = validate(result, context)
                    receipt = _receipt(outputs, output)
                    authorize(context)
                    return {"status": "completed", "result": receipt}

                return terms, commit

            async def action(*args, **kwargs):
                context = direct_context(kwargs)
                authorize(context)
                if "revision" in kwargs:
                    raise TypeError("Reserved action parameters")
                storage = kwargs.pop("storage", None)
                if "action_id" in kwargs or "action" in kwargs:
                    version = kwargs.pop("version", id)
                    if args or kwargs.keys() != {"action_id", "action"}:
                        raise TypeError("Expected only one decision")
                    return await _standalone(action, version, logger, direct=True).run(
                        **kwargs, context=context, storage=storage
                    )
                show = kwargs.pop("preview", True)
                if type(show) is not bool:
                    raise TypeError("Expected boolean preview")
                if not show:
                    if requires_approval:
                        raise TypeError("This action requires approval")
                    values = arguments(bind(args, kwargs), direct=True)
                    return await observe(logger, "execute", fn.__name__, resolve(execute(values, context)))
                if storage is None:
                    raise TypeError("A preview needs storage")
                version = kwargs.pop("version", id)
                timeout = kwargs.pop("approval_timeout_ms", None)
                raw = _canonical(bind(args, kwargs), raw=True)
                return await _standalone(action, version, logger, direct=True)._propose(
                    raw, context=context, storage=storage, approval_timeout_ms=timeout
                )

            async def restore(thread_id, *, storage, context=None, version=id):
                return await _standalone(action, version, logger).restore(thread_id, context=context, storage=storage)

            logger = logging.getLogger("agent_inside.tools")
            action.restore = restore
            action.__name__ = fn.__name__
            action.__doc__ = fn.__doc__
            action._prepare = prepare if ("revision" in params) == ("action_id" in params) else None
            return register(action)

        @wraps(fn)
        def call(*args, **kwargs):
            if "storage" not in params:
                kwargs.pop("storage", None)
            context = direct_context(kwargs)
            return execute(arguments(bind(args, kwargs), direct=True), context)

        async def invoke(args, context):
            result = await resolve(execute(arguments(args), context))
            return wire(result, context)

        call = direct_call(call, "read", fn.__name__)
        call._output_validator = validator
        call._invoke = invoke
        return register(call)

    return decorate
