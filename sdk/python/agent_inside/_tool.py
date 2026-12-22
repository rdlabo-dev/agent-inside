import hashlib
import json
import math
from collections.abc import Callable
from copy import deepcopy
from functools import wraps
from inspect import Parameter, isawaitable, signature
from typing import Any, get_type_hints, overload

from pydantic import BaseModel, ConfigDict, TypeAdapter, create_model

from ._callbacks import resolve
from ._types import _Action, _Enabled, _ReadDecorator


def _canonical(value, *, managed=False):
    """Keep callback values identical to the JSON data used for the preview hash."""
    if managed and isinstance(value, BaseModel):
        # Managed calls persist the original JSON and reconstruct the validated model on resume.
        return deepcopy(value)
    if type(value) is float and not math.isfinite(value):
        raise TypeError("Expected finite JSON input")
    if type(value) is dict and all(type(key) is str for key in value):
        return {key: _canonical(value[key], managed=managed) for key in sorted(value)}
    if type(value) is list:
        return [_canonical(item, managed=managed) for item in value]
    if value is None or type(value) in (str, int, float, bool):
        return value
    raise TypeError("Expected JSON input with string keys")


def _conflict(value):
    return isinstance(value, dict) and value.get("status") == "version_conflict"


@overload
def tool(
    *,
    id: str | None = None,
    enabled: _Enabled = None,
    preview: None = None,
    preview_in_chat: None = None,
    reconcile: None = None,
) -> _ReadDecorator: ...
@overload
def tool(
    *,
    id: str,
    enabled: _Enabled = None,
    preview: Callable[..., Any],
    preview_in_chat: None = None,
    reconcile: Callable[..., Any] | None = None,
) -> Callable[[Callable[..., Any]], _Action]: ...
@overload
def tool(
    *,
    id: str,
    enabled: _Enabled = None,
    preview: None = None,
    preview_in_chat: Callable[..., Any],
    reconcile: Callable[..., Any] | None = None,
) -> Callable[[Callable[..., Any]], _Action]: ...
def tool(*, id=None, enabled=None, preview=None, preview_in_chat=None, reconcile=None):
    """Wrap a read or change. Direct changes execute unless the host sets preview=True."""
    if preview_in_chat is not None and preview is not None:
        raise TypeError("Expected one preview")
    quote = preview_in_chat if preview_in_chat is not None else preview
    if quote is not None and not callable(quote):
        raise TypeError("Expected a preview function")
    if reconcile is not None and (not callable(reconcile) or quote is None):
        raise TypeError("Expected an action with receipt lookup")

    if (quote is not None or id is not None) and (not isinstance(id, str) or not id or id.strip() != id):
        raise TypeError("Expected a tool id")

    def decorate(fn):
        hints = get_type_hints(fn, include_extras=True)
        if "return" not in hints:
            raise TypeError(f"{fn.__name__} needs a return annotation for its output schema")
        fields = {}
        sig = signature(fn)
        params = sig.parameters
        injected = {"context", "revision", "action_id"} if quote is not None else {"context"}
        if quote is not None and "expected_version" in params:
            raise TypeError("Use revision instead of expected_version. Rename any business field named revision.")
        for name, param in params.items():
            if name in injected:
                if param.kind != Parameter.KEYWORD_ONLY:
                    raise TypeError(f"{name} must be keyword-only")
                continue
            if param.kind not in (Parameter.POSITIONAL_OR_KEYWORD, Parameter.KEYWORD_ONLY):
                raise TypeError("Expected named arguments")
            fields[name] = hints[name] if param.default is Parameter.empty else (hints[name], param.default)
        inputs = create_model(
            fn.__name__, __config__=ConfigDict(strict=True, extra="forbid", validate_default=True), **fields
        )
        outputs = TypeAdapter(hints["return"])

        def allowed(context):
            return enabled is None or (enabled(context) if callable(enabled) else enabled) is True

        def validate(value, context):
            if not allowed(context):
                raise PermissionError("Access denied")
            if quote is not None and _conflict(value):
                return {"status": "not_executed"}
            return outputs.validate_python(value, strict=True)

        async def finish(value, context):
            return validate(await value, context)

        def direct_context(kwargs):
            default = params["context"].default if "context" in params else None
            if default is Parameter.empty and "context" not in kwargs:
                raise TypeError("Missing required context")
            return kwargs.pop("context", default)

        def arguments(args, *, direct=False):
            data = inputs.model_validate(args, by_name=True, by_alias=False) if direct else inputs.model_validate(args)
            return {name: getattr(data, name) for name in fields}

        def execute(values, context):
            if "context" in params:
                values["context"] = context
            if not allowed(context):
                raise PermissionError("Access denied")
            value = fn(**values)
            return finish(value, context) if isawaitable(value) else validate(value, context)

        def register(handler):
            handler.id = id
            handler.enabled = enabled
            handler._allowed = allowed
            handler.inputs = inputs
            handler.outputs = outputs
            return handler

        if quote is not None:
            if {"preview", "hash"}.intersection(fields):
                raise TypeError("preview and hash are reserved for direct actions")
            if reconcile is not None and not injected.issubset(params):
                raise TypeError("Missing action parameters")

            def completed(result):
                output = outputs.validate_python(result, strict=True)
                return {"status": "completed", "result": outputs.dump_python(output, mode="json", by_alias=True)}

            async def lookup(*, context, action_id):
                receipt = await resolve(reconcile(context=context, action_id=action_id))
                if isinstance(receipt, dict):
                    if receipt.get("status") == "completed" and "text" in receipt:
                        return completed(receipt)
                    return {"status": receipt.get("status")}
                return {"status": receipt}

            async def prepare(args, context):
                values = _canonical(arguments(args), managed=True)
                if not allowed(context):
                    raise PermissionError("Access denied")
                terms = await resolve(quote(**deepcopy(values), context=context))

                async def commit(write):
                    if not allowed(context):
                        raise PermissionError("Access denied")
                    result = await resolve(fn(**values, context=context, **write))
                    if _conflict(result):
                        return {"status": "not_executed"}
                    return completed(result)

                return terms, commit

            async def action(*args, preview=False, hash=None, **kwargs):
                if type(preview) is not bool or (hash is not None and (not preview or not isinstance(hash, str))):
                    raise TypeError("Expected preview=True with a hash")
                context = direct_context(kwargs)
                if not allowed(context):
                    raise PermissionError("Access denied")
                if "action_id" in kwargs or "revision" in kwargs:
                    raise TypeError("Reserved action parameters")
                values = arguments(sig.bind_partial(*args, **kwargs).arguments, direct=True)
                if preview:
                    if not allowed(context):
                        raise PermissionError("Access denied")
                    values = _canonical(values)
                    payload = json.dumps([id, values], separators=(",", ":"), ensure_ascii=False, allow_nan=False)
                    expected = hashlib.sha256(payload.encode()).hexdigest()
                    if hash != expected:
                        terms = await resolve(quote(**values, context=context))
                        if not allowed(context):
                            raise PermissionError("Access denied")
                        from ._turn import Turn

                        public = Turn.public_preview(json.dumps(terms, allow_nan=False, ensure_ascii=False))
                        if public is None:
                            raise ValueError("Invalid preview")
                        return {"preview": json.loads(public), "hash": expected}
                return await resolve(execute(values, context))

            action.__name__ = fn.__name__
            action.__doc__ = fn.__doc__
            action._prepare = prepare
            action.in_chat = preview_in_chat is not None
            action._reconcile = lookup if reconcile is not None else None
            return register(action)

        @wraps(fn)
        def call(*args, **kwargs):
            context = direct_context(kwargs)
            bound = sig.bind_partial(*args, **kwargs)
            return execute(arguments(bound.arguments, direct=True), context)

        async def invoke(args, context):
            result = await resolve(execute(arguments(args), context))
            return outputs.dump_python(result, mode="json", by_alias=True)

        call._invoke = invoke
        return register(call)

    return decorate
