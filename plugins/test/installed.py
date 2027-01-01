"""Replay the fixture panel using the installed wheels' public factories."""

import asyncio
import json
import sys
from importlib.metadata import requires, version

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, PluginRead, PluginTool
from factories import factories
from invoke import calculate, invoke

from sdk import PANEL, journey, replay, same_json

plugins: list[AgentPlugin] = [make() for make in factories]
assert [plugin.id for plugin in plugins] == PANEL["ids"]
for plugin in plugins:
    name = "agent-inside-" + plugin.id
    assert version(name) == version("agent-inside")
    assert f"agent-inside=={version('agent-inside')}" in requires(name)
    assert f"agent_inside_{plugin.id.replace('-', '_')}._runtime._calculators" not in sys.modules

    _, question, field, description, values, expected = next(
        row for row in PANEL["cases"] if row[5] and row[5][0] == plugin.id
    )
    assert calculate(plugin, question, field, description, values) == expected[1:]
    calls = []

    def track_reads():
        calls.append(1)
        return ()

    for step, text in [(0, question), (1, "Hello there!")]:
        ctx = BeforeGenerateInput(question=text, step=step, tools=(), answer_only=False, get_reads=track_reads)
        assert plugin.hooks.before_generate(ctx) is None
    assert not calls, plugin.id

by_id = {plugin.id: plugin for plugin in plugins}
for name, key, question, rows, expected in PANEL["columns"]:
    reads = []
    for slot, (tool, schema, result) in enumerate(rows):
        info = PluginTool(
            name=tool, description="Read a measurement", input_schema={"type": "object"}, output_schema=schema
        )
        reads.append(PluginRead(tool=info, args={"slot": slot}, result=result))
    assert same_json(invoke(by_id[key], question, tuple(reads)), expected), name


def observe(plugin, received):
    def generate(ctx):
        output = plugin.hooks.before_generate(ctx)
        if output:
            for note in output["notes"]:
                received.append((plugin.id, json.loads(note["text"])["calculation"]["field"]))
        return output

    return AgentPlugin(id=plugin.id, hooks=AgentHooks(before_generate=generate))


async def check_choice(row, shape):
    key, question, first, description, _, expected, others = row
    control = await journey(row, [], shape)
    assert not control[1]
    reference = None if expected else control
    for ids in PANEL["setups"]:
        if key not in ids:
            continue
        received = []
        result = await journey(row, [observe(by_id[name], received) for name in ids], shape)
        assert received == ([(key, expected[0])] if expected else []), question
        if reference is not None:
            assert same_json(result, reference), question
            continue
        field, fact = expected
        label = description if field == first else others[field][0]
        note = dict(plugin=key, field=field, description=label)
        assert result[1] == [dict(note, array="items", facts=[fact]) if shape == "list" else dict(note, fact=fact)]
        assert same_json(result[0][0], control[0][0])
        assert same_json(result[2], control[2])
        reference = result


async def main():
    for row in PANEL["choices"]:
        await check_choice(row, "record")
        await check_choice(row, "list")
    print(json.dumps(await replay(by_id)))


asyncio.run(main())
