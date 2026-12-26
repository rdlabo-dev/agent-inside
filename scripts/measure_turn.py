"""Measure one fresh SDK import, agent setup with first turn and warm local turns."""

import asyncio
import json
from time import perf_counter
from types import SimpleNamespace


async def main():
    start = perf_counter()
    from agent_inside import Agent

    imported = perf_counter()
    agent = Agent(SimpleNamespace(generate=lambda *args, **kwargs: {"text": "OK"}))
    result = await agent.run("Question")
    assert result.output == "OK"
    first = perf_counter()
    for _ in range(100):
        await agent.run("Question")
    warmed = perf_counter()
    for _ in range(500):
        await agent.run("Question")
    print(
        json.dumps(
            {
                "import": 1000 * (imported - start),
                "first": 1000 * (first - imported),
                "warm": 1000 * (perf_counter() - warmed) / 500,
            }
        )
    )


asyncio.run(main())
