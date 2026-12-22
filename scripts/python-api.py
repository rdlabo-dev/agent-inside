"""Render public Python signatures without importing the native extension."""

import re

import griffe

package = griffe.load("agent_inside", search_paths=["sdk/python"], allow_inspection=False)
private_type = re.compile(r"\b_\w+")


def signature(obj):
    # Keep public annotations without exposing internal protocols or unpacked options.
    for param in obj.parameters:
        if private_type.search(str(param.annotation)):
            param.annotation = None
    if obj.is_function and private_type.search(str(obj.returns)):
        return obj.signature(return_type=False)
    return obj.signature()


def render(obj, prefix=""):
    if not obj.docstring or not obj.docstring.value.strip():
        raise ValueError(f"Missing docstring for {obj.path}")
    keyword = "async " if "async" in obj.labels else ""
    print(f"\n### `{keyword}{prefix}{obj.name}`\n\n{obj.docstring.value}\n")
    print(f"```text\n{prefix}{signature(obj)}\n```")


def methods(cls, prefix):
    for name, member in cls.members.items():
        if not name.startswith("_") and member.is_function:
            render(member, prefix)


print("# Python API\n\n## `agent_inside`")
for name in package.exports:
    obj = package[name]
    render(obj)
    if obj.is_class:
        methods(obj, f"{name.lower()}.")

print(
    "\n## Threads\n\nUse the object returned by `agent.thread()`. Chat supports `run`. Actions support `resume` and `restore`."
)
methods(package["_agent.Thread"], "thread.")
methods(package["_agent._ApprovalThread"], "thread.")
print("\n## Keyword options for `agent.run` and `thread.run`\n\n```python")
for name, field in package["_types._RunOptions"].members.items():
    print(f"{name}: {field.annotation}")
print("```")

for module in sorted(package.modules.values(), key=lambda item: item.name):
    if not module.name.startswith("_"):
        print(f"\n## `{module.path}`")
        for name, member in module.members.items():
            if not name.startswith("_") and not member.is_alias:
                render(member)
