"""Tool fields shared by the MCP server and the offline Playground."""


def tool_fields(operations, key):
    spec = operations.specs[key]
    output = spec.get("outputSchema")
    if output and operations.handler(key).paginate:
        output = {
            "anyOf": [
                *output.get("anyOf", [output]),
                {
                    "type": "object",
                    "required": ["text", "nextCursor", "restarted"],
                    "properties": {
                        "text": {"type": "string"},
                        "nextCursor": {"type": ["string", "null"]},
                        "restarted": {"type": "boolean"},
                    },
                    "additionalProperties": False,
                },
            ]
        }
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
