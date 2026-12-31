"""Replay the full fixture panel using the installed wheel's public factories."""

import asyncio
import sys
from types import SimpleNamespace

import agent_inside_plugins
from agent_inside import Agent, ReadFactsPlugin
from contract import IDS, PANEL

from sdk import journey, replay

plugins: list[ReadFactsPlugin] = [getattr(agent_inside_plugins, name)() for name in agent_inside_plugins.__all__]
assert sorted(plugin.id for plugin in plugins) == IDS
assert "agent_inside_plugins._calculators" not in sys.modules
by_id = {plugin.id: plugin for plugin in plugins}


async def check_choice(row, shape):
    key, _, first, description, _, expected, others = row
    plugin = by_id[key]
    received = []

    def provide(reading):
        received.append(reading.field)
        return plugin.provide_read_facts(reading)

    observed = SimpleNamespace(id=key, matches_field=plugin.matches_field, provide_read_facts=provide)

    def make(model, plugins, read):
        return Agent(model, tools=[read], plugins=plugins)

    control = await journey(make, row, [], shape)
    result = await journey(make, row, [observed], shape)
    assert received == ([expected[0]] if expected else []), row[1]
    if expected:
        field, fact = expected
        label = description if field == first else others[field][0]
        note = dict(plugin=key, field=field, description=label)
        assert result[1] == [dict(note, array="items", facts=[fact]) if shape == "list" else dict(note, fact=fact)]
        assert result[2] == control[2]
    else:
        assert result == control


async def main():
    for row in PANEL["choices"]:
        await check_choice(row, "record")
        await check_choice(row, "list")
    await replay(
        lambda model, ids, read: Agent(model, tools=[read], plugins=[by_id[key] for key in ids]), installed=True
    )


asyncio.run(main())
