"""Call an installed calculator exactly as a third-party plugin."""

import json

from agent_inside import AgentPlugin, BeforeGenerateInput, PluginRead, PluginTool


def invoke(plugin: AgentPlugin, question: str, reads: tuple[PluginRead, ...]):
    generate = plugin.hooks.before_generate
    assert generate is not None
    output = generate(
        BeforeGenerateInput(question=question, step=1, tools=(), answer_only=True, get_reads=lambda: reads)
    )
    if output is None:
        return None
    assert set(output) == {"notes"} and output["notes"]
    return [[note["read_index"], json.loads(note["text"])] for note in output["notes"]]


def calculate(plugin: AgentPlugin, question: str, field: str, description: str, values: list[str]) -> list[str] | None:
    schema = {
        "type": "array",
        "items": {"type": "object", "properties": {field: {"type": "number", "description": description}}},
    }
    tool = PluginTool(name="listItems", description="List items", input_schema={"type": "object"}, output_schema=schema)
    reading = PluginRead(tool=tool, args={}, result=[{field: json.loads(value)} for value in values])
    notes = invoke(plugin, question, (reading,))
    if notes is None:
        return None
    facts = notes[0][1]["calculation"]["facts"]
    assert len(facts) == len(values)
    assert notes == [[0, {"calculation": dict(plugin=plugin.id, field=field, description=description, facts=facts)}]]
    return facts
