from copy import deepcopy
from functools import wraps
from inspect import Parameter, isawaitable, signature
from typing import get_type_hints

from pydantic import ConfigDict, TypeAdapter, create_model

from ._callbacks import resolve


def tool(*, enabled=None, preview=None, preview_in_chat=None, reconcile=None):
    """Wrap a read or declare an approval-only action with a preview."""
    if preview_in_chat is not None and preview is not None:
        raise TypeError("Expected one preview")
    quote = preview_in_chat if preview_in_chat is not None else preview
    if quote is not None and not callable(quote):
        raise TypeError("Expected a preview function")
    if reconcile is not None and (not callable(reconcile) or quote is None):
        raise TypeError("Expected an action with receipt lookup")

    if quote is not None and not callable(reconcile):
        raise TypeError("Actions need receipt lookup")

    def decorate(fn):
        hints = get_type_hints(fn)
        if "return" not in hints:
            raise TypeError(f"{fn.__name__} needs a return annotation for its output schema")
        fields = {}
        sig = signature(fn)
        params = sig.parameters
        if quote is not None and "expected_version" in params:
            raise TypeError("Use revision instead of expected_version. Rename any business field named revision.")
        for name, param in params.items():
            if name == "context" or (quote is not None and name in ("revision", "action_id")):
                if param.kind != Parameter.KEYWORD_ONLY:
                    raise TypeError(f"{name} must be keyword-only")
                continue
            if param.kind not in (Parameter.POSITIONAL_OR_KEYWORD, Parameter.KEYWORD_ONLY):
                raise TypeError("Expected named arguments")
            fields[name] = (hints[name], ... if param.default is Parameter.empty else param.default)
        inputs = create_model(fn.__name__, __config__=ConfigDict(strict=True, extra="forbid"), **fields)
        outputs = TypeAdapter(hints["return"])

        def allowed(context):
            return enabled is None or (enabled(context) if callable(enabled) else enabled) is True

        if quote is not None:
            required = {"context", "revision", "action_id"}
            if not required.issubset(params):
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
                data = inputs.model_validate(args)
                values = deepcopy({name: getattr(data, name) for name in fields})
                if not allowed(context):
                    raise PermissionError("Access denied")
                terms = await resolve(quote(**deepcopy(values), context=context))

                async def commit(write):
                    if not allowed(context):
                        raise PermissionError("Access denied")
                    result = await resolve(fn(**values, context=context, **write))
                    if isinstance(result, dict) and result.get("status") == "version_conflict":
                        return {"status": "not_executed"}
                    return completed(result)

                return terms, commit

            def action(*args, **kwargs):
                raise TypeError("Actions require thread approval")

            action.__name__ = fn.__name__
            action.__doc__ = fn.__doc__
            action.enabled = enabled
            action._allowed = allowed
            action.inputs = inputs
            action.outputs = outputs
            action._prepare = prepare
            action.in_chat = preview_in_chat is not None
            action._reconcile = lookup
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
            result = await resolve(execute(args, context))
            return outputs.dump_python(result, mode="json")

        call._allowed = allowed
        call.enabled = enabled
        call._invoke = invoke
        call.inputs = inputs
        call.outputs = outputs
        return call

    return decorate
