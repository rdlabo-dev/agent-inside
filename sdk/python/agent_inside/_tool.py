from functools import wraps
from inspect import Parameter, isawaitable, signature
from typing import get_type_hints

from pydantic import ConfigDict, TypeAdapter, create_model


def tool(*, enabled=None, preview=None, preview_in_chat=None, reconcile=None):
    """Wrap a read or declare an approval-only action with a preview."""
    if preview_in_chat is not None and preview is not None:
        raise TypeError("Expected one preview")
    quote = preview_in_chat if preview_in_chat is not None else preview
    if quote is not None and not callable(quote):
        raise TypeError("Expected a preview function")
    if reconcile is not None and (not callable(reconcile) or quote is None):
        raise TypeError("Expected an action with receipt lookup")

    def decorate(fn):
        hints = get_type_hints(fn)
        fields = {}
        sig = signature(fn)
        params = sig.parameters
        for name, param in params.items():
            if name == "context" or (quote is not None and name in ("expected_version", "idempotency_key")):
                if param.kind != Parameter.KEYWORD_ONLY:
                    raise TypeError("context must be keyword-only")
                continue
            if param.kind not in (Parameter.POSITIONAL_OR_KEYWORD, Parameter.KEYWORD_ONLY):
                raise TypeError("Expected named arguments")
            fields[name] = (hints[name], ... if param.default is Parameter.empty else param.default)
        inputs = create_model(fn.__name__, __config__=ConfigDict(strict=True, extra="forbid"), **fields)
        outputs = TypeAdapter(hints["return"])

        def allowed(context):
            return enabled is None or (enabled(context) if callable(enabled) else enabled) is True

        if quote is not None:
            required = {"context", "expected_version", "idempotency_key"}
            if not required.issubset(params):
                raise TypeError("Missing action parameters")

            async def perform(args, context, write=None):
                data = inputs.model_validate(args)
                values = {name: getattr(data, name) for name in fields}
                if not allowed(context):
                    raise PermissionError("Access denied")
                callback = quote if write is None else fn
                result = callback(**values, context=context, **(write or {}))
                if isawaitable(result):
                    result = await result
                if write is None:
                    return result
                if isinstance(result, dict) and result.get("status") == "version_conflict":
                    return "not_executed"
                outputs.validate_python(result, strict=True)
                return "completed"

            def action(*args, **kwargs):
                raise TypeError("Actions require thread approval")

            action.__name__ = fn.__name__
            action.__doc__ = fn.__doc__
            action.allowed = allowed
            action.inputs = inputs
            action.outputs = outputs
            action._perform = perform
            action.in_chat = preview_in_chat is not None
            action._reconcile = reconcile
            return action

        def validate(value, context):
            if not allowed(context):
                raise PermissionError("Access denied")
            return outputs.validate_python(value, strict=True)

        async def finish(value, context):
            return validate(await value, context)

        def execute(args, context):
            data = inputs.model_validate(args)
            values = {name: getattr(data, name) for name in fields}
            if "context" in params:
                values["context"] = context
            if not allowed(context):
                raise PermissionError("Access denied")
            value = fn(**values)
            return finish(value, context) if isawaitable(value) else validate(value, context)

        @wraps(fn)
        def call(*args, **kwargs):
            context = kwargs.pop("context", None) if "context" not in params else None
            bound = sig.bind(*args, **kwargs)
            bound.apply_defaults()
            context = bound.arguments.pop("context", context)
            return execute(bound.arguments, context)

        async def invoke(args, context):
            result = execute(args, context)
            if isawaitable(result):
                result = await result
            return outputs.dump_python(result, mode="json")

        call.allowed = allowed
        call.enabled = enabled
        call.invoke = invoke
        call.inputs = inputs
        call.outputs = outputs
        return call

    return decorate
