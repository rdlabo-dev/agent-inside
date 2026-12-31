"""Replay the fixture panel using the installed wheels' public factories."""

import asyncio
import json
import sys
from importlib.metadata import requires, version
from types import SimpleNamespace

from agent_inside import ReadFactsPlugin
from factories import factories

from sdk import PANEL, journey, replay, same_json

plugins: list[ReadFactsPlugin] = [make() for make in factories]
assert [plugin.id for plugin in plugins] == PANEL["ids"]
for plugin in plugins:
    name = "agent-inside-" + plugin.id
    assert version(name) == version("agent-inside")
    assert f"agent-inside=={version('agent-inside')}" in requires(name)
    assert f"agent_inside_{plugin.id.replace('-', '_')}._runtime._calculators" not in sys.modules
by_id = {plugin.id: plugin for plugin in plugins}


def observe(plugin, received):
    def provide(reading):
        received.append((plugin.id, reading.field))
        return plugin.provide_read_facts(reading)

    return SimpleNamespace(id=plugin.id, matches_field=plugin.matches_field, provide_read_facts=provide)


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
