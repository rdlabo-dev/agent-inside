"""Tool fields shared by the MCP server and the offline Playground."""

from copy import deepcopy

from ._tools import _PAGE


def tool_fields(operations, key):
    spec = operations.specs[key]
    output = spec.get("outputSchema")
    if output and operations.handler(key).paginate:
        branches = [output, deepcopy(_PAGE["output"])]
        output = {"type": "object", "anyOf": branches} if output.get("type") == "object" else {"anyOf": branches}
    fields = dict(
        name=key,
        description=spec["description"],
        inputSchema=spec["parameters"],
        outputSchema=output,
        annotations={"readOnlyHint": spec["kind"] != "action"},
    )
    title = operations.handler(key).title
    if title is not None:
        fields["title"] = title
    return fields
