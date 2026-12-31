"""Use the checkout's real SDK with a scripted model. No inference credentials or service access."""

import asyncio
import json
from copy import deepcopy
from typing import Annotated, TypedDict

from agent_inside import Agent, memory_storage, tool
from calculators import same_json
from contract import CASES, IDS, SETUPS
from pydantic import Field


async def journey(make_agent, row, plugins, revoke=False):
    name, question, field, description, tokens, _ = row
    values = [json.loads(t) for t in tokens]
    executions, requests = [], []
    allowed = True
    kind = float | None if None in values else float
    Measurement = TypedDict("Measurement", {field: Annotated[kind, Field(description=description)]})

    @tool(enabled=lambda _: allowed)
    def readMeasure(slot: int) -> Measurement:
        """Read a measurement"""
        nonlocal allowed
        executions.append(slot)
        if revoke:
            allowed = False
        return {field: values[slot], "privateTag": "must-never-cross"}

    class Scripted:
        def generate(self, text, **options):
            assert text == question
            requests.append(deepcopy(options))
            if len(requests) == 1 and values:
                return {"calls": [dict(name="readMeasure", args={"slot": slot}) for slot in range(len(values))]}
            return {"text": "done"}

    agent = make_agent(Scripted(), plugins, readMeasure)
    storage = memory_storage()
    if revoke:
        try:
            await agent.run(question, storage=storage)
        except PermissionError:
            assert len(requests) == len(executions) == 1
            return
        raise AssertionError("Revocation must stop the turn")
    result = await agent.run(question, storage=storage)
    assert result.status == "completed" and result.output == "done", (name, result)
    assert len(requests) == result.usage.requests == (2 if values else 1)
    assert executions == list(range(len(values)))
    saved = (await storage.load(result.thread_id))["messages"]
    assert saved[0]["content"] == question
    tools = saved[-1].get("tools", [])
    portable = values if all(n is None or abs(n) < 2**53 for n in values) else []
    assert same_json([t["output"] for t in tools], [{field: n} for n in portable]), (name, tools, values)
    assert "must-never-cross" not in json.dumps([requests, saved])
    notes = []
    for entry in requests[-1]["history"]:
        output = entry["result"]
        if isinstance(output, dict):
            continue
        original, note = output.split("\n")
        assert json.loads(original) == tools[len(notes)]["output"]
        notes.append(json.loads(note)["calculation"])
    return requests, notes, saved, len(tools)


async def replay(make_agent):
    report = []
    for row in CASES:
        name, _, field, _, _, expected = row
        base, empty, baseline_messages, _ = await journey(make_agent, row, [])
        assert not empty
        for ids in SETUPS[1:]:
            requests, notes, saved, saved_reads = await journey(make_agent, row, ids)
            wanted = []
            if expected and expected[0] in ids:
                wanted = [dict(plugin=expected[0], field=field, fact=fact) for fact in expected[1:]]
            assert notes == wanted, (name, ids, notes, wanted)
            assert same_json(saved, baseline_messages), (name, ids)
            assert same_json(base[0], requests[0])
            assert wanted or same_json(requests, base)
            report.append([name, ids, notes, len(row[4]), len(requests), saved_reads])
    first = next(row for row in CASES if row[4])
    await journey(make_agent, [*first[:4], first[4][:1], None], IDS, True)
    print(json.dumps(report))


if __name__ == "__main__":
    from turn import for_turn

    asyncio.run(replay(lambda model, ids, read: Agent(for_turn(model, ids), tools=[read])))
