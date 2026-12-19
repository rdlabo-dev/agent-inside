"""Build the Python index with Griffe without loading native code or optional providers."""

import sys
from ast import literal_eval

import griffe

package = griffe.load("agent_inside", search_paths=["sdk/python"], allow_inspection=False)
operations = set()


def describe(item, *, method=False):
    heading = "####" if method else "###"
    doc = item.docstring
    if not doc or not doc.value.strip():
        raise ValueError(f"Missing docstring for {item.path}")
    print(f"{heading} `{item.name}`\n")
    if item.is_function or (item.is_class and "__init__" in item.members):
        print(f"```python\n{(item.final_target if item.is_alias else item).signature()}\n```\n")
    print(doc.value.strip(), "\n", sep="")


for module in [package, *sorted(package.modules.values(), key=lambda m: m.name)]:
    if module.name.startswith("_"):
        continue
    if module is not package and module.modules:
        raise ValueError(f"Add public subpackage support before exporting {module.path}")
    exports = module.exports
    if not exports or len(set(exports)) != len(exports):
        raise ValueError(f"Declare unique public names in {module.path}.__all__")
    for name, item in module.members.items():
        if (
            not name.startswith("_")
            and not item.is_alias
            and (item.is_class or item.is_function)
            and name not in exports
        ):
            raise ValueError(f"Declare {item.path} in __all__ or make it private")
    print(f"## {module.path}\n")
    for name in sorted(exports):
        item = module[name]
        describe(item)
        if module is package and (item.is_function or name in ("Agent", "ToolKind")):
            operations.add(name)
        if not item.is_class:
            continue
        for key, member in item.members.items():
            if key.startswith("_"):
                continue
            if name == "ToolKind" and member.is_attribute:
                operations.add(f"ToolKind.{key}={literal_eval(str(member.value))}")
            if member.is_function or member.has_labels("property"):
                describe(member, method=True)
                if module is package and name in ("Agent", "Thread"):
                    operations.add(f"{name}.{key}")


def parameters(path, *, forwarded=False):
    params = package[path].parameters
    if forwarded and not any(p.kind == griffe.ParameterKind.var_keyword for p in params):
        raise ValueError(f"Check the forwarding contract of {path}")
    return {
        p.name: "!" if p.required else "?"
        for p in params
        if p.name != "self" and not (forwarded and p.kind == griffe.ParameterKind.var_keyword)
    }


def fields(group, options):
    operations.update(f"{group}.{name}{marker}" for name, marker in options.items())


fields("Constructor", parameters("Agent.__init__"))
fields("Open", parameters("Agent.thread"))
# Follow the keyword options to the implementation behind **options.
options = parameters("Agent._run")
for internal in ("question", "prior", "journal", "bind_catalog"):
    del options[internal]
del options["steering"], options["run_id"]  # asyncio control and host journal identity
for group, method in (("Run", "Agent.run"), ("Turn", "Thread.run")):
    public = parameters(method, forwarded=True)
    if public.pop("question") != "!" or str(package[method].returns) != "Result":
        raise ValueError(f"Expected {method} to take a question and return Result")
    fields(group, options | public)
decision = parameters("Thread.resume")
del decision["context"], decision["budget"]
fields("Decision", decision)
allowance = parameters("_TokenAccount.__init__")
del allowance["accounts"]
# TypeScript can derive the account from a trusted scope. Compare explicit accounts.
if allowance.pop("account_id") != "!":
    raise ValueError("Python token accounts require an explicit account ID")
fields("Allowance", dict(allowance, account_id="?"))
fields("Limits", dict.fromkeys(literal_eval(str(package["_LIMITS"].value)), "?"))

for group, name in (("Result", "Result"), ("Accounting", "Usage")):
    # Nullable counts and text are always reported. A field defaulting to None
    # represents a payload present only on particular outcomes.
    attributes = {
        k: "?" if v.value is not None and str(v.value) == "None" else "!"
        for k, v in package[name].members.items()
        if v.is_attribute and not k.startswith("_")
    }
    if name == "Result":
        # Python exposes raw runtime diagnostics alongside the portable status.
        del attributes["proposal"], attributes["retry_after_ms"], attributes["finish_reason"]
        attributes["finish_reason"] = attributes.pop("status")
    fields(group, attributes)

for status in literal_eval(str(package["Result.status"].annotation).removeprefix("Literal")):
    operations.add(f"Status.{status}")
for code, (status, _) in literal_eval(str(package["_http._ERRORS"].value)).items():
    if code != "version_conflict":  # Python journal revision conflict
        operations.add(f"HTTP.{code}={status}")

if sys.argv[1:]:
    expected = set(sys.argv[1:])
    if expected != operations:
        raise ValueError(
            f"SDK mismatch. Missing in Python {sorted(expected - operations)}, extra {sorted(operations - expected)}"
        )
