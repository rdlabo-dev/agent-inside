"""Check installed Python calls, including keyword names, defaults and overloads."""

import inspect
import json
import pkgutil
import sys
import types
import typing
from importlib import import_module

import agent_inside


def annotation(value):
    # Public classes may move between private modules. Normalize unions independently of order.
    if isinstance(value, list):
        return "[" + ", ".join(map(annotation, value)) + "]"
    origin = typing.get_origin(value)
    if origin is None:
        return getattr(value, "__name__", repr(value))
    args = list(map(annotation, typing.get_args(value)))
    if origin in (types.UnionType, typing.Union):
        return " | ".join(sorted(args))
    if origin is typing.Literal:
        args.sort()
    return f"{annotation(origin)}[{', '.join(args)}]"


def signature(fn):
    types_by_name = typing.get_type_hints(fn, include_extras=True)
    params = {}
    for index, (name, param) in enumerate(inspect.signature(fn).parameters.items()):
        hint = types_by_name.get(name)
        if typing.get_origin(hint) is typing.Unpack:
            options = typing.get_args(hint)[0]
            params.update(fields(typing.get_origin(options) or options))
            continue
        key = str(index) if param.kind in (param.POSITIONAL_ONLY, param.VAR_POSITIONAL, param.VAR_KEYWORD) else name
        item = {"kind": param.kind.name, "type": annotation(hint)}
        if param.kind in (param.POSITIONAL_ONLY, param.POSITIONAL_OR_KEYWORD):
            item["position"] = index
        if param.default is not param.empty:
            item["default"] = repr(param.default)
        if param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD):
            item["optional"] = True
        params[key] = item
    return {
        "async": inspect.iscoroutinefunction(fn),
        "return": annotation(types_by_name.get("return")),
        "params": params,
    }


def fields(cls):
    return {
        name: {"type": annotation(hint), "optional": name in cls.__optional_keys__}
        for name, hint in typing.get_type_hints(cls).items()
    }


def attributes(cls):
    # Adding a public attribute is compatible. __init__ separately covers required fields.
    return {
        name: {"type": annotation(hint), "optional": True}
        for name, hint in typing.get_type_hints(cls).items()
        if not name.startswith("_")
    }


def surface():
    api = {}
    modules = [agent_inside]
    modules.extend(
        import_module(f"agent_inside.{info.name}")
        for info in pkgutil.iter_modules(agent_inside.__path__)
        if not info.name.startswith("_")
    )
    for mod in modules:
        names = getattr(mod, "__all__", None)
        if names is None:
            names = [
                n
                for n, x in vars(mod).items()
                if not n.startswith("_") and getattr(x, "__module__", None) == mod.__name__
            ]
        for name in names:
            obj = getattr(mod, name)
            path = f"{mod.__name__}.{name}"
            if typing.is_typeddict(obj):
                api[path] = [{"params": fields(obj)}]
            elif inspect.isclass(obj):
                api[path] = [{"class": True, "params": attributes(obj)}]
                for method, fn in vars(obj).items():
                    if inspect.isfunction(fn) and (method == "__init__" or not method.startswith("_")):
                        api[f"{path}.{method}"] = [signature(f) for f in typing.get_overloads(fn) or [fn]]
            elif inspect.isfunction(obj):
                api[path] = [signature(f) for f in typing.get_overloads(obj) or [obj]]
            else:
                api[path] = [{"alias": annotation(obj.__value__), "params": {}}]
    return api


def accepts(old, new):
    if old | {"params": {}} != new | {"params": {}}:
        return False
    before, after = old["params"], new["params"]
    return before.items() <= after.items() and all(
        "default" in after[k] or after[k].get("optional") for k in after.keys() - before.keys()
    )


def changes(old, new):
    for name, calls in old.items():
        for call in calls:
            if not any(accepts(call, current) for current in new.get(name, [])):
                yield f"{name} no longer supports {call}"


if __name__ == "__main__":
    if sys.argv[1:]:
        errors = list(changes(*json.load(sys.stdin)))
        if errors:
            raise SystemExit("\n".join(errors))
    else:
        print(json.dumps(surface(), sort_keys=True))
