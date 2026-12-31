"""Replay the full fixture panel using the installed wheel's public factories."""

import asyncio
import sys

import agent_inside_plugins
from agent_inside import Agent, ReadFactsPlugin
from contract import IDS

from sdk import replay

plugins: list[ReadFactsPlugin] = [getattr(agent_inside_plugins, name)() for name in agent_inside_plugins.__all__]
assert sorted(plugin.id for plugin in plugins) == IDS
assert "agent_inside_plugins._calculators" not in sys.modules
by_id = {plugin.id: plugin for plugin in plugins}

asyncio.run(replay(lambda model, ids, read: Agent(model, tools=[read], plugins=[by_id[key] for key in ids])))
