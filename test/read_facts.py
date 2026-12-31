import asyncio
import json
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, NotRequired, TypedDict
from unittest import TestCase

from agent_inside import Agent, AgentError, memory_storage, tool
from pydantic import ConfigDict, Field

fixtures = json.loads(Path(__file__).with_name("read-facts.json").read_text())
measurements = fixtures["measurements"]
selection = [dict(field="count", **row) for row in fixtures["selection"]]


async def journey(row, plugins, access=None):
    field, reads = row["field"], row["reads"]
    question, description = measurements[field]["question"], measurements[field]["description"]
    values = [n for batch in reads for n in batch]
    calls, requests = [], []
    shape, mixed = row.get("shape"), row.get("mixed")
    prior = row.get("resumed")
    kind = float | None if row.get("nullable") or None in values else float
    if row.get("undescribed"):
        description = None

    def refresh(schema):
        if calls and row["schemaError"] == "unicode":
            schema["description"] = "\ud800"
        elif calls:
            raise RuntimeError("failed schema refresh")

    prop = Field(description=description, json_schema_extra=refresh if row.get("schemaError") else None)
    cost = Annotated[int, Field(description=description if "itemSchema" in row else fixtures["costDescription"])]
    extra = {"label": Annotated[str, Field(description="Product name")], "cost": cost} if shape else {}
    value = Annotated[kind, prop]
    if shape == "array" and any(None in items for items in values):
        value = NotRequired[value]
    Item = TypedDict("Item", {**extra, field: value})
    if "itemSchema" in row:
        Item.__pydantic_config__ = ConfigDict(json_schema_extra=row["itemSchema"])
    Reading = Item
    if shape == "array":
        Reading = list[Item]
    if shape == "items":
        size = Annotated[int, Field(description=fixtures["boxCountDescription"])]
        Reading = TypedDict("Page", {"items": list[Item], "count": size})
    Other = TypedDict("Price", {"cost": cost}) if mixed == "price" else Reading

    def reading(n, slot):
        if mixed == "price" and not slot:
            return {"cost": n}
        if not shape:
            return {field: n}
        if shape == "box":
            return dict(fixtures["box"], count=n)
        items = [fixtures["box"] if value is None else dict(fixtures["box"], count=value) for value in n]
        return {"items": items, "count": len(items)} if shape == "items" else items

    def enabled(_):
        return access is None or access.allowed

    def read(slot):
        calls.append(slot)
        if access and access.when == "read":
            access.allowed = False
        result = reading(fixtures["previousCount"] if prior else values[slot], slot)
        if isinstance(result, dict):
            result["privateTag"] = "must-never-cross"
        return result

    @tool(enabled=enabled)
    def measure(slot: int) -> Reading:
        """Read a measurement."""
        return read(slot)

    @tool(enabled=enabled)
    def another(slot: int) -> Other:
        """Read a measurement."""
        return read(slot)

    class Model:
        def generate(self, text, **options):
            if text == "Earlier question":
                if not calls:
                    return {"calls": [dict(name="measure", args={"slot": 0})]}
                return {"text": "Earlier answer"}
            assert text == question
            batch = reads[len(requests)] if len(requests) < len(reads) else None
            requests.append(deepcopy(options))
            if not batch:
                return {"text": "done"}
            # A custom model does not own the schema used for calculation.
            schema = options["tools"]["measure"]["outputSchema"]
            if field in schema.get("properties", {}):
                schema["properties"][field]["description"] = "tampered"
            reply = {"calls": []}
            for i in range(len(batch)):
                other = not i if mixed == "price" else mixed and i
                reply["calls"].append(dict(name="another" if other else "measure", args={"slot": len(calls) + i}))
            return (reply, row["tokens"]) if row.get("tokens") is not None else reply

    limits = {"max_steps": row["maxSteps"]} if "maxSteps" in row else None
    options = {"plugins": plugins} if plugins else {}
    agent = Agent(Model(), tools=[measure, another], limits=limits, **options)
    storage = memory_storage()
    thread_id = fixtures["threadId"]
    if prior:
        await Agent(Model(), tools=[measure, another]).run("Earlier question", storage=storage, new_thread_id=thread_id)
        calls.clear()
        prior = False
        run = agent.run(question, storage=storage, thread_id=thread_id)
    else:
        run = agent.run(question, storage=storage, new_thread_id=thread_id, token_budget=row.get("tokenBudget"))
    if row.get("schemaError") == "required":
        with TestCase().assertRaisesRegex(RuntimeError, "failed schema refresh"):
            await run
        assert len(requests) == 1 and calls == [0]
        return requests, await storage.load(thread_id)
    if row.get("tokenBudget"):
        with TestCase().assertRaises(AgentError) as stopped:
            await run
        assert stopped.exception.reason == "limit" and stopped.exception.limit_reason == "token_budget"
        assert len(requests) == 1 and calls == [0]
        return requests, await storage.load(thread_id)
    if access:
        with TestCase().assertRaises(PermissionError):
            await run
        assert len(requests) == 1 and calls == [0]
        return
    result = await run
    assert result.status == "completed" and result.output == "done"
    assert len(requests) == result.usage.requests == len(reads) + 1
    executed = row.get("executed", values)
    assert calls == list(range(len(executed)))
    saved = await storage.load(result.thread_id)
    assert [t["output"] for t in saved["messages"][-1]["tools"]] == [
        reading(n, slot) for slot, n in enumerate(executed)
    ]
    assert "must-never-cross" not in json.dumps([requests, saved])
    return requests, saved


class Calculator:
    def __init__(self, field):
        self.id = measurements[field]["plugin"]
        self.field = field
        self.inputs = []
        self.candidates = []

    def matches_field(self, *args):
        self.candidates.append(args)
        return args[1:] == (self.field, measurements[self.field]["description"])

    def provide_read_facts(self, reading):
        self.inputs.append(reading)
        values = reading.values
        if reading.field == "seconds":
            return (f"{float(values[0]) / 60:g}min",) if len(values) == 1 else None
        if all(n.isdigit() for n in values):
            return tuple(str(int(n) % 2 == 0).lower() for n in values)
        return None


async def check_isolation(row, baseline, failures):
    # A failed plugin cannot suppress a valid calculation, regardless of registration order.
    good = Calculator(row["field"])
    expected = await journey(row, [good])
    assert expected != baseline
    for broken in failures:
        assert await journey(row, [broken]) == baseline
        assert await journey(row, [broken, good]) == expected
        assert await journey(row, [good, broken]) == expected


async def async_selector(*args):
    return False


async def async_plugin(reading):
    return tuple(fixtures["conflict"])


def fail(*args):
    raise ArithmeticError("failed calculation")


def mutate_value(reading):
    reading.values[0] = "3"


def mutate_field(reading):
    reading.field = "private"


async def main():
    other = SimpleNamespace(id="other2", matches_field=lambda *_: True, provide_read_facts=lambda _: None)
    model = SimpleNamespace(generate=lambda *args, **kw: None)
    for plugins in [
        [other, deepcopy(other)],
        [SimpleNamespace(id=other.id, provide_read_facts=other.provide_read_facts)],
        [SimpleNamespace(id=other.id, matches_field=other.matches_field)],
        *([SimpleNamespace(**{**vars(other), "matches_field": bad})] for bad in (True, None)),
        *([SimpleNamespace(**{**vars(other), "id": i})] for i in fixtures["invalidIds"]),
    ]:
        with TestCase().assertRaises(TypeError):
            Agent(model, plugins=plugins)

    for row in [*fixtures["cases"], *selection]:
        field = row["field"]
        info = measurements[field]
        shape = row.get("shape")
        calculator = Calculator(field)
        unexpected = []
        declined = SimpleNamespace(id=other.id, matches_field=lambda *_: False, provide_read_facts=unexpected.append)
        requests, saved = await journey(row, [declined, calculator])
        assert not unexpected
        if any(row.get(key) for key in ("itemSchema", "schemaError", "undescribed", "tokenBudget", "executed")):
            assert not calculator.candidates
        else:
            metadata = {(info["question"], field, info["description"])}
            if shape:
                metadata.add((info["question"], "cost", fixtures["costDescription"]))
            if shape == "items":
                metadata.add((info["question"], field, fixtures["boxCountDescription"]))
            assert set(calculator.candidates) == metadata
        assert [reading._asdict() for reading in calculator.inputs] == [
            dict(question=info["question"], field=field, description=info["description"], values=tuple(values))
            for values in row["snapshots"]
        ], row
        for reading in calculator.inputs:
            with TestCase().assertRaises(AttributeError):
                mutate_field(reading)

        # Strip only the expected facts before comparing every request and the saved messages.
        for i, facts in enumerate(row["facts"], start=1):
            if facts:
                for entry, fact in zip(requests[i]["history"], facts, strict=True):
                    if fact is None:
                        continue
                    raw, note = entry["result"].split("\n")
                    expected = dict(fact=fact) if isinstance(fact, str) else fact
                    calculation = dict(plugin=calculator.id, field=field, description=info["description"], **expected)
                    assert json.loads(note) == {"calculation": calculation}
                    entry["result"] = json.loads(raw)
        assert (requests, saved) == await journey(row, []), row

    # A non-match or competing columns must never release a value.
    box = selection[0]
    plain = await journey(box, [])

    def matches_count(_, name, desc):
        return name == "count"

    for selectors in [
        [lambda *_: False],
        [lambda *_: True],
        [matches_count, lambda _, name, desc: name == "cost"],
        [matches_count, lambda *_: True],
    ]:
        readers = []
        for i, selector in enumerate(selectors):
            reader = Calculator("seconds" if i else "count")
            reader.matches_field = selector
            readers.append(reader)
        assert await journey(box, readers) == plain
        assert not any(reader.inputs for reader in readers)

    # A failed match discards even a previous vote for a different column.
    broken = []
    for selector in [lambda _, name, desc: True if name == "cost" else 1, async_selector, fail]:
        reader = Calculator("seconds")
        reader.matches_field = selector
        broken.append(reader)
    await check_isolation(box, plain, broken)
    assert not any(reader.inputs for reader in broken)

    access = SimpleNamespace(when="select", allowed=True, matches=0)

    def revoke(*_):
        access.matches += 1
        access.allowed = False
        return True

    revoking = Calculator("count")
    revoking.matches_field = revoke
    await journey(box, [revoking], access)
    assert access.matches == 1 and not revoking.inputs

    pair = fixtures["cases"][0]
    baseline = await journey(pair, [])
    even = Calculator(pair["field"])
    conflict = SimpleNamespace(
        id=other.id, matches_field=matches_count, provide_read_facts=lambda _: tuple(fixtures["conflict"])
    )
    assert await journey(pair, [conflict, even]) == baseline
    assert await journey(pair, [even, conflict]) == baseline

    bad = [tuple(result) if isinstance(result, list) else result for result in fixtures["badResults"]]
    callbacks = [lambda _, result=result: result for result in bad]
    callbacks.extend([async_plugin, fail, mutate_value, mutate_field, lambda _: ("x" * 65536, "y")])
    await check_isolation(
        pair,
        baseline,
        [
            SimpleNamespace(id=other.id, matches_field=matches_count, provide_read_facts=callback)
            for callback in callbacks
        ],
    )

    revoked = fixtures["revoked"]
    for when, expected in revoked["seen"].items():
        access = SimpleNamespace(when=when, allowed=True)
        seen = []

        def plugin(name):
            def provide(_):
                seen.append(name)
                if access.when == name:
                    access.allowed = False
                if name == "last":
                    return ("true",)
                return None

            return SimpleNamespace(id=name, matches_field=matches_count, provide_read_facts=provide)

        await journey(revoked, [plugin("first"), plugin("last")], access)
        assert seen == expected

    budget = fixtures["budget"]
    await check_isolation(
        budget,
        await journey(budget, []),
        [
            SimpleNamespace(
                id=other.id,
                matches_field=matches_count,
                provide_read_facts=lambda reading, fact=text * length: (fact,) * len(reading.values),
            )
            for text, length in fixtures["invalidLargeFacts"]
        ],
    )

    # All four facts fit individually. Only the complete four-read request exceeds the limit.
    fact = "x" * budget["factSize"]
    sizes = []

    def long_facts(reading):
        sizes.append(len(reading.values))
        return (fact,) * len(reading.values)

    large = SimpleNamespace(id="long", matches_field=matches_count, provide_read_facts=long_facts)
    smaller = dict(budget, reads=[budget["reads"][0][:-1]])
    requests, _ = await journey(smaller, [large])
    assert fact in json.dumps(requests[-1])
    assert await journey(budget, [large]) == await journey(budget, [])
    assert sizes == [3, 4]


if __name__ == "__main__":
    asyncio.run(main())
