"""Use the checkout's real SDK with a scripted model. No inference credentials or service access."""

import asyncio
import json
from copy import deepcopy
from typing import Annotated, TypedDict

from agent_inside import Agent, memory_storage, tool
from calculators import same_json
from contract import CASES, IDS, SETUPS
from pydantic import Field


async def journey(make_agent, row, plugins, shape, revoke=False):
    name, question, field, description, tokens, _, *extra = row
    values = [json.loads(t) for t in tokens]
    executions, requests = [], []
    allowed = True
    kind = float | None if None in values else float
    columns = {field: Annotated[kind, Field(description=description)]}
    reads = [{field: value} for value in values]
    if extra:
        for other, (label, value) in extra[0].items():
            columns[other] = Annotated[float | None, Field(description=label)]
            reads[0][other] = value
    if shape in ("record", "list"):
        columns.update(title=str, priceJPY=Annotated[int, Field(description="Price including tax (JPY)")])
        for i, item in enumerate(reads):
            item.update(title=f"Offer {i}", priceJPY=3200 + i)
    Measurement = TypedDict("Measurement", columns)
    if shape == "list":
        Measurement = TypedDict("Listing", {"items": list[Measurement]})
        if reads:
            reads = [{"items": reads}]

    @tool(enabled=lambda _: allowed)
    def readMeasure(slot: int) -> Measurement:
        """Read a measurement"""
        nonlocal allowed
        executions.append(slot)
        if revoke:
            allowed = False
        return {**reads[slot], "privateTag": "must-never-cross"}

    class Scripted:
        def generate(self, text, **options):
            assert text == question
            requests.append(deepcopy(options))
            if len(requests) == 1 and values:
                return {"calls": [dict(name="readMeasure", args={"slot": slot}) for slot in range(len(reads))]}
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
    assert executions == list(range(len(reads)))
    saved = (await storage.load(result.thread_id))["messages"]
    assert saved[0]["content"] == question
    tools = saved[-1].get("tools", [])
    portable = reads if all(n is None or abs(n) < 2**53 for n in values) else []
    assert same_json([t["output"] for t in tools], portable), (name, tools, values)
    assert "must-never-cross" not in json.dumps([requests, saved])
    notes = []
    for entry in requests[-1]["history"]:
        output = entry["result"]
        if isinstance(output, dict):
            continue
        original, note = output.split("\n")
        assert json.loads(original) == tools[len(notes)]["output"]
        notes.append(json.loads(note)["calculation"])
    return requests, notes, saved, len(executions), len(tools)


async def replay(make_agent, *, installed=False):
    all_reports = {}
    for shape in ("single", "record", "list") if installed else ("legacy",):
        report = []
        for row in CASES:
            name, _, field, description, _, expected = row
            base, empty, baseline_messages, _, _ = await journey(make_agent, row, [], shape)
            assert not empty
            for ids in SETUPS[1:]:
                requests, notes, saved, count, saved_reads = await journey(make_agent, row, ids, shape)
                wanted = []
                if expected and expected[0] in ids:
                    note = dict(plugin=expected[0], field=field)
                    if installed:
                        note["description"] = description
                    wanted = (
                        [dict(note, array="items", facts=expected[1:])]
                        if shape == "list"
                        else [dict(note, fact=fact) for fact in expected[1:]]
                    )
                assert notes == wanted, (name, ids, notes, wanted)
                assert same_json(saved, baseline_messages), (name, ids)
                assert same_json(base[0], requests[0])
                assert wanted or same_json(requests, base)
                report.append([name, ids, notes, count, len(requests), saved_reads])
        all_reports[shape] = report
    first = next(row for row in CASES if row[4])
    await journey(make_agent, [*first[:4], first[4][:1], None], IDS, "record" if installed else "legacy", True)
    print(json.dumps(all_reports if installed else all_reports["legacy"]))


if __name__ == "__main__":
    from turn import for_turn

    asyncio.run(replay(lambda model, ids, read: Agent(for_turn(model, ids), tools=[read])))
