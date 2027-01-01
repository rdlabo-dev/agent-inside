"""Exercise the installed SDK with a scripted model. No inference credentials or service access."""

import asyncio
import json
from copy import deepcopy
from pathlib import Path
from typing import Annotated, Any, TypedDict

from agent_inside import Agent, AgentHooks, AgentPlugin, AsyncAgentHooks, AsyncAgentPlugin, memory_storage, tool
from pydantic import Field, JsonValue

PANEL = json.loads(Path("dist/panel.json").read_text())


def same_json(left, right):
    """Native dict equality treats JSON booleans as integers, unlike the JS adapter."""
    if type(left) in (float, int) and type(right) in (float, int):
        return left == right
    if type(left) is not type(right):
        return False
    if type(left) is dict:
        return left.keys() == right.keys() and all(same_json(left[k], right[k]) for k in left)
    if type(left) in (list, tuple):
        return len(left) == len(right) and all(same_json(a, b) for a, b in zip(left, right, strict=True))
    return left == right


async def journey(row, plugins, shape, revoke=False, projection=None):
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
    if shape != "single":
        if "title" not in columns:
            columns["title"] = str
            for i, item in enumerate(reads):
                item["title"] = f"Offer {i}"
        if "priceJPY" not in columns:
            columns["priceJPY"] = Annotated[int, Field(description="Price including tax (JPY)")]
            for i, item in enumerate(reads):
                item["priceJPY"] = 3200 + i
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

    agent = Agent(Scripted(), tools=[readMeasure], plugins=plugins)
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
        assert same_json(json.loads(original), projection if projection is not None else tools[len(notes)]["output"])
        notes.append(json.loads(note)["calculation"])
    return requests, notes, saved, len(executions), len(tools)


async def replay(by_id):
    await check_siblings(by_id)
    for plugin in by_id.values():
        await check_projection(plugin)
    all_reports = {}
    for shape in ("single", "record", "list"):
        report = []
        for row in PANEL["cases"]:
            name, _, field, description, _, expected = row
            base, empty, baseline_messages, _, _ = await journey(row, [], shape)
            assert not empty
            for ids in PANEL["setups"]:
                if not ids:
                    continue
                requests, notes, saved, count, saved_reads = await journey(row, [by_id[key] for key in ids], shape)
                wanted = []
                if expected and expected[0] in ids:
                    note = dict(plugin=expected[0], field=field, description=description)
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
    first = next(row for row in PANEL["cases"] if row[4])
    await journey([*first[:4], first[4][:1], None], list(by_id.values()), "record", True)
    return all_reports


async def check_siblings(by_id):
    for key, question, field, description, kind, data, expected in PANEL["siblings"]:
        Measurement = TypedDict("Measurement", {field: Annotated[int, Field(description=description)]})
        schemas = {
            "same": Measurement,
            "unknown": Any,
            "json": JsonValue,
            "unrelated": TypedDict("Item", {"status": str}),
        }

        @tool()
        def first() -> Measurement:
            """Read an item"""
            return data[0]

        @tool()
        def second() -> schemas[kind]:
            """Read an item"""
            return data[1]

        seen, requests = [], []

        def inspect(ctx):
            if ctx.step:
                seen.append([r.result for r in ctx.get_reads()])

        observer = AgentPlugin(id="inspect-reads", hooks=AgentHooks(before_generate=inspect))

        class Scripted:
            def generate(self, text, **options):
                requests.append(options)
                if len(requests) == 1:
                    return {"calls": [dict(name=name, args={}) for name in ("first", "second")]}
                return {"text": "done"}

        await Agent(Scripted(), tools=[first, second], plugins=[by_id[key], observer]).run(question)
        assert same_json(seen, [data]), (key, kind)
        outputs = [entry["result"] for entry in requests[1]["history"]]
        assert same_json(outputs, expected), (key, kind, outputs)


async def check_projection(plugin):
    row = next(item for item in PANEL["cases"] if item[5] and item[5][0] == plugin.id)
    _, expected, saved, _, _ = await journey(row, [plugin], "list")
    titles = [f"Offer {i}" for i in range(len(row[4]))]
    reviewed = []

    def project(ctx):
        if ctx.step:
            return {"replacements": [{"read_index": 0, "result": titles}]}

    async def review(ctx):
        if ctx.text:
            await asyncio.sleep(0)
            reviewed.append(ctx.get_reads()[0].result)

    display = AsyncAgentPlugin(
        id="titles", timeout_ms=1000, hooks=AsyncAgentHooks(before_generate=project, after_generate=review)
    )
    for order in ([display, plugin], [plugin, display]):
        _, notes, actual, _, _ = await journey(row, order, "list", projection=titles)
        assert notes == expected and same_json(actual, saved)
        assert same_json(reviewed, [saved[-1]["tools"][0]["output"]])
        reviewed.clear()
