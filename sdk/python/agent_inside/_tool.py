import hashlib
import json
from copy import deepcopy
from functools import wraps
from inspect import Parameter, isawaitable, signature
from typing import Annotated, get_type_hints

from pydantic import ConfigDict, Field, TypeAdapter, create_model
from pydantic.fields import FieldInfo

from ._callbacks import resolve


def _canonical(value):
    """Keep callback values identical to the JSON data used for the preview hash."""
    if type(value) is dict and all(type(key) is str for key in value):
        return {key: _canonical(value[key]) for key in sorted(value)}
    if type(value) is list:
        return [_canonical(item) for item in value]
    if value is None or type(value) in (str, int, float, bool):
        return value
    raise TypeError("Expected JSON input with string keys")


def _conflict(value):
    return isinstance(value, dict) and value.get("status") == "version_conflict"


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
        hints = get_type_hints(fn)
        annotated = get_type_hints(fn, include_extras=True)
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
            hint = hints[name]
            # Preserve descriptions without activating previously ignored validators or aliases.
            for meta in getattr(annotated[name], "__metadata__", ()):
                if not isinstance(meta, FieldInfo):
                    continue
                extra = meta.json_schema_extra
                header = (
                    {"x-mcp-header": extra["x-mcp-header"]}
                    if isinstance(extra, dict) and "x-mcp-header" in extra
                    else None
                )
                if meta.description or header:
                    hint = Annotated[hint, Field(description=meta.description, json_schema_extra=header)]
            fields[name] = (hint, ... if param.default is Parameter.empty else param.default)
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

        def arguments(args):
            data = inputs.model_validate(args)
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
                return {"status": "completed", "result": outputs.dump_python(output, mode="json")}

            async def lookup(*, context, action_id):
                receipt = await resolve(reconcile(context=context, action_id=action_id))
                if isinstance(receipt, dict):
                    if receipt.get("status") == "completed" and "text" in receipt:
                        return completed(receipt)
                    return {"status": receipt.get("status")}
                return {"status": receipt}

            async def prepare(args, context):
                values = deepcopy(arguments(args))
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
                context = kwargs.pop("context", None)
                if not allowed(context):
                    raise PermissionError("Access denied")
                if "action_id" in kwargs or "revision" in kwargs:
                    raise TypeError("Reserved action parameters")
                values = arguments(sig.bind_partial(*args, **kwargs).arguments)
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
                        public = {key: terms[key] for key in ("summary", "changes")}
                        if "warnings" in terms:
                            public["warnings"] = terms["warnings"]
                        return {"preview": public, "hash": expected}
                return await resolve(execute(values, context))

            action.__name__ = fn.__name__
            action.__doc__ = fn.__doc__
            action._prepare = prepare
            action.in_chat = preview_in_chat is not None
            action._reconcile = lookup if reconcile is not None else None
            return register(action)

        @wraps(fn)
        def call(*args, **kwargs):
            context = kwargs.pop("context", None) if "context" not in params else None
            bound = sig.bind(*args, **kwargs)
            bound.apply_defaults()
            context = bound.arguments.pop("context", context)
            return execute(arguments(bound.arguments), context)

        async def invoke(args, context):
            result = await resolve(execute(arguments(args), context))
            return outputs.dump_python(result, mode="json")

        call._invoke = invoke
        return register(call)

    return decorate
