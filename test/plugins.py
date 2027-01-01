import asyncio
import json
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, NotRequired, TypedDict
from unittest import TestCase

from agent_inside import (
    Agent,
    AgentError,
    AgentHooks,
    AgentPlugin,
    AsyncAgentHooks,
    AsyncAgentPlugin,
    memory_storage,
    tool,
)
from pydantic import AfterValidator, ConfigDict, Field

fixtures = json.loads(Path(__file__).with_name("read-facts.json").read_text())
checks = json.loads(Path(__file__).with_suffix(".json").read_text())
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
        if "refreshes" in row:
            if calls:
                row["refreshes"].append(len(calls))
        elif calls and row["schemaError"] == "unicode":
            schema["description"] = "\ud800"
        elif calls and row["schemaError"] == "changed":
            schema["description"] = "Updated"
        elif calls:
            raise RuntimeError("failed schema refresh")

    prop = Field(
        description=description, json_schema_extra=refresh if row.get("schemaError") or "refreshes" in row else None
    )

    def price_label(schema):
        schema["description"] = row["priceLabels"][len(calls)]

    cost = Annotated[
        int,
        Field(
            description=description if "itemSchema" in row else fixtures["costDescription"],
            json_schema_extra=price_label if "priceLabels" in row else None,
        ),
    ]
    extra = {"label": Annotated[str, Field(description="Product name")], "cost": cost} if shape else {}
    value = Annotated[kind, prop]
    if shape == "array" and any(None in items for items in values):
        value = NotRequired[value]
    Item = TypedDict("Item", {**extra, field: value})

    def middle_schema(schema):
        if len(calls) == 1:
            if row["middleSchema"] == "changed":
                schema["properties"][field]["description"] = "Count of cases"
            else:
                schema["properties"] = dict(reversed(schema["properties"].items()))

    if "middleSchema" in row:
        Item.__pydantic_config__ = ConfigDict(json_schema_extra=middle_schema)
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
        if row.get("transform"):
            slot -= 1
        if access and access.when == "read":
            access.allowed = False
        result = reading(fixtures["previousCount"] if prior else values[slot], slot)
        if isinstance(result, dict):
            result["privateTag"] = "must-never-cross"
        return result

    Slot = Annotated[int, AfterValidator(lambda n: n + 1)] if row.get("transform") else int

    @tool(enabled=False)
    def hidden() -> str:
        """must-never-cross"""
        raise AssertionError("Disabled tool")

    @tool(enabled=enabled)
    def measure(slot: Slot) -> Reading:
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
            batch = reads[len(requests)] if len(requests) < len(reads) else None
            requests.append(dict(deepcopy(options), text=text))
            if not batch:
                return {"text": "done"}
            # A custom model cannot change the public definition used by the hook.
            schema = options["tools"]["measure"]["outputSchema"]
            if field in schema.get("properties", {}):
                schema["properties"][field]["description"] = "tampered"
            reply = {"calls": []}
            for i in range(len(batch)):
                other = len(calls) + i == 0 if mixed == "price" else mixed and i
                reply["calls"].append(dict(name="another" if other else "measure", args={"slot": len(calls) + i}))
            return (reply, row["tokens"]) if row.get("tokens") is not None else reply

    limits = {"max_steps": row["maxSteps"]} if "maxSteps" in row else None
    options = {"plugins": plugins} if plugins else {}
    agent = Agent(Model(), tools=[measure, another, hidden], limits=limits, **options)
    storage = memory_storage()
    thread_id = fixtures["threadId"]
    if prior:
        await Agent(Model(), tools=[measure, another, hidden]).run(
            "Earlier question", storage=storage, new_thread_id=thread_id
        )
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
    assert calls == ([1] if row.get("transform") else list(range(len(executed))))
    saved = await storage.load(result.thread_id)
    if row.get("transform"):
        assert "tools" not in saved["messages"][-1]
    else:
        assert [t["output"] for t in saved["messages"][-1]["tools"]] == [
            reading(n, slot) for slot, n in enumerate(executed)
        ]
    assert "must-never-cross" not in json.dumps([requests, saved])
    return requests, saved


def plugin(name, callback):
    return AgentPlugin(id=name, hooks=AgentHooks(before_generate=callback))


def on_follow_up(name, callback):
    return plugin(name, lambda ctx: callback(ctx) if ctx.step else None)


async def check_snapshots():
    # Replay the original list, nullable and mixed-tool requests. A trusted
    # plugin sees every public column, never prior turns or incomplete batches.
    for row in [*fixtures["cases"], *selection, *checks["unverified"], *checks["repeated"], checks["changing"]]:
        snapshots = []

        def observe(ctx):
            reads = ctx.get_reads()
            snapshots.append((ctx, reads, ctx.get_reads()))
            if reads:
                return {"notes": [{"read_index": i, "text": f"slot {i}"} for i in range(len(reads))]}

        requests, saved = await journey(row, [plugin("other", lambda _: None), plugin("observe", observe)])
        for i, (request, snapshot) in enumerate(zip(requests, snapshots, strict=True)):
            ctx, reads, again = snapshot
            count = sum(map(len, row["reads"][:i]))
            fresh = 0 if row.get("executed") or row.get("schemaError") or row.get("transform") else count
            if "fresh" in row:
                fresh = row["fresh"][i]
            assert vars(ctx).keys() == {"answer_only", "get_reads", "question", "step", "tools"}
            assert ctx.question == measurements[row["field"]]["question"]
            assert ctx.step == i and ctx.answer_only == (count >= row.get("maxSteps", 5))
            assert [t.name for t in ctx.tools] == ([] if ctx.answer_only else ["measure", "another"])
            assert len(reads) == fresh and again == reads
            with TestCase().assertRaises(RuntimeError):
                ctx.get_reads()
            assert "must-never-cross" not in str(snapshot) and "tampered" not in str(snapshot)
            for definition in (*ctx.tools, *(r.tool for r in reads)):
                assert vars(definition).keys() == {"description", "input_schema", "name", "output_schema"}
                assert definition.input_schema["properties"]["slot"] and definition.output_schema
            if not reads:
                continue
            # The current answer-only refresh supersedes any temporary catalog.
            if "priceLabels" in row:
                assert reads[0].tool.output_schema["properties"]["cost"]["description"] == row["priceLabels"][i]
            records = saved["messages"][-1]["tools"]
            for j, (read, entry) in enumerate(zip(reads, request["history"][-fresh:], strict=True)):
                assert vars(read).keys() == {"tool", "args", "result"}
                assert read.tool.name == records[j]["name"] and read.args == {"slot": j}
                assert read.result == records[j]["output"]
                raw, note = entry["result"].split("\n")
                assert note == f"slot {j}"
                entry["result"] = json.loads(raw)
        # Only model-visible fresh notes may differ from the control.
        assert (requests, saved) == await journey(row, []), row


async def check_definitions():
    # Repeated calls must retain the input definition shown to the model
    # at each call. The next generation can use a different unit or no tools.
    case = checks["prices"]
    units, heights = case["units"], case["heights"]
    for max_steps in (2, 3):
        offered, snapshots = [], []

        def describe(schema):
            schema["description"] = units[len(offered)]

        @tool()
        def quote(height: Annotated[int, Field(json_schema_extra=describe)]) -> int:
            """Quote shipping."""
            return 7

        def generate(text, *, tools, **options):
            field = tools["quote"]["inputSchema"]["properties"]["height"] if tools else {}
            offered.append(field.get("description"))
            field["description"] = "edited by provider"
            if len(offered) > len(heights):
                return {"text": "Quoted"}
            return {"calls": [{"name": "quote", "args": {"height": heights[len(offered) - 1]}}]}

        def inspect(ctx):
            snapshots.append(
                [
                    (r.args["height"], r.tool.input_schema["properties"]["height"]["description"])
                    for r in ctx.get_reads()
                ]
            )

        agent = Agent(
            SimpleNamespace(generate=generate),
            tools=[quote],
            plugins=[plugin("compare", inspect)],
            limits={"max_steps": max_steps},
        )
        await agent.run(case["question"])
        assert offered == [units[0], units[1], None if max_steps == 2 else units[2]]
        expected = list(zip(heights, units[:2], strict=True))
        assert snapshots == [[], expected[:1], expected]


async def check_composition(pair, baseline):
    # Intersect tool subsets while preserving a single view for all hooks.
    combined = [
        dict(change, text=text) for change, text in zip(checks["composition"], fixtures["conflict"], strict=True)
    ]
    for order in [combined, combined[::-1]]:
        snapshots = []

        def propose(ctx, change):
            snapshots.append((change["id"], [t.name for t in ctx.tools], ctx.get_reads()))
            return {
                "active_tools": change["tools"],
                "context": change["context"],
                "notes": [{"read_index": 0, "text": change["text"]}],
            }

        plugins = [on_follow_up(p["id"], lambda ctx, p=p: propose(ctx, p)) for p in order]
        requests, saved = await journey(pair, plugins)
        assert [(name, tools) for name, tools, _ in snapshots] == [(p["id"], ["measure", "another"]) for p in order]
        assert snapshots[0][2] == snapshots[1][2]
        reply = requests[1]
        assert list(reply["tools"]) == ["measure"]
        assert (
            reply["text"]
            == "Context:\n" + "\n".join(p["context"] for p in order) + "\n\n" + measurements["count"]["question"]
        )
        first, second = reply["history"]
        raw, *notes = first["result"].split("\n")
        assert json.loads(raw) == {"count": 4} and notes == [p["text"] for p in order]
        assert second["result"] == {"count": 3} and saved == baseline[1]

    for groups in [[[]], [["another"], ["measure"]]]:
        plugins = [
            on_follow_up(f"only{i}", lambda _, group=group: {"active_tools": group}) for i, group in enumerate(groups)
        ]
        requests, _ = await journey(pair, plugins)
        assert requests[1]["tools"] == {}

    # A saved result is never fresh, and an answer-only request cannot reopen a tool.
    def stale(ctx):
        if not ctx.step:
            return {"context": "ignore", "notes": [{"read_index": 0, "text": "prior"}]}

    resumed = next(row for row in fixtures["cases"] if row.get("resumed"))
    assert await journey(resumed, [plugin("prior", stale)]) == await journey(resumed, [])
    answer = next(row for row in fixtures["cases"] if row.get("maxSteps") == 1)
    reopen = on_follow_up("reopen", lambda _: {"active_tools": ["measure"], "context": "ignore"})
    assert await journey(answer, [reopen]) == await journey(answer, [])

    # No post-lookup schema refresh before the first get_reads(). All
    # readers within one inference can share the refreshed definition.
    row = dict(answer, refreshes=[])
    seen = []

    def inspect(ctx):
        seen.append(len(row["refreshes"]))
        ctx.get_reads()
        ctx.get_reads()
        seen.append(len(row["refreshes"]))

    plain = await journey(row, [plugin("other", lambda _: None)])
    assert not row["refreshes"]
    assert await journey(row, [on_follow_up("first", inspect), on_follow_up("second", inspect)]) == plain
    assert seen == [0, 1, 1, 1]


async def check_isolation(row, failures):
    # A failed proposal must never invalidate a complete one.
    def hint(ctx):
        read = ctx.get_reads()[0]
        text = json.dumps([vars(ctx.tools[0]), read.result, read.args], ensure_ascii=False)
        return {"context": "Confirmed", "notes": [{"read_index": 0, "text": text}]}

    good = on_follow_up("good", hint)
    plain = await journey(row, [])
    expected = await journey(row, [good])
    assert expected != plain
    for callback in failures:
        broken = on_follow_up("broken", callback)
        assert await journey(row, [broken]) == plain
        assert await journey(row, [broken, good]) == expected
        assert await journey(row, [good, broken]) == expected


async def check_failures(pair):
    def key_names(note):
        return {("read_index" if k == "readIndex" else k): v for k, v in note.items()}

    invalid = [
        {"active_tools": ["measure", "hidden"]},
        {"active_tools": ["missing"]},
        {"active_tools": "measure"},
        {"context": "x" * 65536},
        {"context": "🌍" * 4097},
        {"context": "\ud800"},
        {"\ud800": "invalid key"},
        {"notes": [None]},
        {"notes": [{"read_index": 0, "text": "\ud800"}]},
        *({"notes": [{"read_index": index, "text": "bad index"}]} for index in checks["invalidIndices"]),
        *({"notes": [{"read_index": 0, "text": "valid"}, key_names(note)]} for note in checks["invalidNotes"]),
    ]

    def fail(_):
        raise RuntimeError("failed")

    async def asynchronous(_):
        return {"context": "too late"}

    def mutate(ctx):
        ctx.get_reads()[0].result["count"] = 0
        ctx.get_reads()[0].args["slot"] = 3
        ctx.tools[0].input_schema["properties"].clear()
        ctx.tools[0].output_schema["properties"]["count"]["description"] = "mutated"

    await check_isolation(
        pair,
        [
            *(lambda _, result=result: result for result in fixtures["badResults"]),
            *(lambda _, result=result: {"context": "discard", **result} for result in invalid),
            fail,
            asynchronous,
            mutate,
        ],
    )

    # A retained accessor must expire before even the next plugin is entered.
    kept = []
    expired = []

    def check(ctx):
        try:
            kept[-1]()
        except RuntimeError:
            expired.append(ctx.step)

    await journey(pair, [plugin("keep", lambda ctx: kept.append(ctx.get_reads)), plugin("check", check)])
    assert expired == [0, 1]
    with TestCase().assertRaises(RuntimeError):
        kept[-1]()


async def check_access():
    revoked = fixtures["revoked"]
    for when, expected in revoked["seen"].items():
        access = SimpleNamespace(when=when, allowed=True)
        seen, released = [], []

        def observe(ctx, name):
            seen.append(name)
            if access.when == name:
                access.allowed = False
            if ctx.get_reads():
                released.append(name)

        plugins = [on_follow_up(name, lambda ctx, name=name: observe(ctx, name)) for name in ("first", "last")]
        await journey(revoked, plugins, access)
        assert seen == expected and released == [name for name in expected if name != when]

    # A callback cannot catch an observed loss of permission and restore access.
    access = SimpleNamespace(when="temporary", allowed=True)
    denied = []

    def revoke(ctx):
        for allowed in (False, True):
            access.allowed = allowed
            try:
                ctx.get_reads()
            except PermissionError:
                denied.append(allowed)

    later = on_follow_up("later", lambda _: denied.append("invoked"))
    await journey(revoked, [on_follow_up("revoke", revoke), later], access)
    assert denied == [False, True]


async def check_budget():
    budget = fixtures["budget"]

    def annotate(reads, text):
        return {"notes": [{"read_index": i, "text": text} for i in range(len(reads))]}

    await check_isolation(
        budget,
        [lambda ctx, text=t * n: annotate(ctx.get_reads(), text) for t, n in fixtures["invalidLargeFacts"]],
    )
    sizes = []
    long_text = "x" * budget["factSize"]

    def large(ctx):
        reads = ctx.get_reads()
        sizes.append(len(reads))
        return annotate(reads, long_text)

    plugins = [on_follow_up("long", large)]
    smaller = dict(budget, reads=[budget["reads"][0][:-1]])
    requests, _ = await journey(smaller, plugins)
    assert long_text in json.dumps(requests[-1])
    assert await journey(budget, plugins) == await journey(budget, [])
    assert sizes == [3, 4]

    # An empty result must leave the full budget for the selector and the context.
    full = checks["fullBudget"]
    requests, _ = await journey(
        fixtures["cases"][0],
        [
            on_follow_up("empty", lambda _: {}),
            on_follow_up("select", lambda _: {"active_tools": [full["tool"]] * full["copies"]}),
            on_follow_up("label", lambda _: {"context": full["context"]}),
        ],
    )
    assert list(requests[1]["tools"]) == [full["tool"]]
    assert requests[1]["text"] == "Context:\n" + full["context"] + "\n\n" + measurements["count"]["question"]


async def check_structured():
    # Structured retries may receive context. Files and screen data stay private.
    case = checks["structured"]
    seen = []
    replies = iter([case["first"], json.dumps(case["answer"])])

    def inspect(ctx):
        seen.append((ctx.question, ctx.step, ctx.answer_only))
        return {"context": case["context"]}

    def generate(text, *, files, **options):
        assert case["context"] in text and "screen only" in text
        assert files[0]["data"] == bytes([1])
        return {"text": next(replies)}

    agent = Agent(SimpleNamespace(generate=generate), plugins=[plugin("format", inspect)])
    result = await agent.run(
        case["question"],
        ephemeral={"display": "screen only"},
        files=[{"media_type": "image/png", "data": bytes([1])}],
        output=TypedDict("Answer", {"guests": int}),
    )
    assert result.output == case["answer"]
    assert seen == [(case["question"], 0, False), (case["question"], 1, True)]


async def check_async_schema():
    labels = ["Per pack", "Per pack"]
    row = dict(field="count", reads=[[4]], mixed="price", priceLabels=labels)
    plain = await journey(row, [])
    seen = []

    async def inspect(ctx):
        if ctx.step:
            seen.append(len(ctx.get_reads()))
            await asyncio.sleep(0)
            labels[1] = "Per item"
            seen.append(len(ctx.get_reads()))
            return {"notes": [{"read_index": 0, "text": "Per pack"}]}

    first = AsyncAgentPlugin(id="inspect", hooks=AsyncAgentHooks(before_generate=inspect), timeout_ms=1000)
    second = on_follow_up("observe", lambda ctx: seen.append(len(ctx.get_reads())))
    actual = await journey(row, [first, second])
    assert seen == [1, 0, 0], seen
    assert actual == plain


async def check_model_arguments():
    # A custom Python model can supply keys that JSON would silently stringify.
    executed = []

    @tool()
    def stock(items: dict[str, int]) -> int:
        """Count items in the selected bins."""
        executed.append(items)
        return sum(items.values())

    async def run(items, plugins):
        replies = iter([{"calls": [{"name": "stock", "args": {"items": items}}]}, {"text": "done"}])
        model = SimpleNamespace(generate=lambda *args, **kwargs: next(replies))
        result = await Agent(model, tools=[stock], plugins=plugins).run("Check stock")
        assert result.output == "done" and result.usage.requests == 2

    for hooks in (None, AgentHooks(after_generate=lambda _: None), AgentHooks(on_validation_error=lambda _: None)):
        plugins = [AgentPlugin(id="noop", hooks=hooks)] if hooks else []
        for invalid in ({1: 3}, {"1": 4, 1: 3}):
            await run(invalid, plugins)
            assert not executed

    # The model still owns its response and can change it while the hook awaits.
    original = {"1": 4}
    reviewed = []

    async def review(ctx):
        if ctx.calls:
            asyncio.get_running_loop().call_soon(original.update, {"1": 3})
            await asyncio.sleep(0)
            reviewed.append(ctx.calls[0]["args"]["items"])

    reviewer = AsyncAgentPlugin(id="review", hooks=AsyncAgentHooks(after_generate=review), timeout_ms=1000)
    await run(original, [reviewer])
    assert original == {"1": 3}
    assert reviewed == executed == [{"1": 4}]


async def check_action():
    # A model cannot restore a filtered action by mutating the request.
    action = checks["action"]
    seen, hooks, previews, writes = [], [], [], []

    def preview(guests, *, context):
        previews.append(guests)
        return {"summary": "Reserve?", "revision": "1", "changes": {"guests": guests}}

    @tool(id="booking.reserve", preview=preview)
    def reserve(guests: int, *, context, revision, action_id) -> str:
        """Reserve seats."""
        writes.append(guests)
        return "Booked"

    def generate(question, *, tools, **_):
        guests = action["proposals"][len(seen)]
        seen.append(list(tools))
        if not tools:
            tools["reserve"] = {}
        return {"calls": [{"name": "reserve", "args": {"guests": guests}}]}

    def limit(ctx):
        hooks.append(ctx.step)
        if not ctx.step:
            return {"active_tools": []}

    agent = Agent(SimpleNamespace(generate=generate), tools=[reserve], version="1", plugins=[plugin("limit", limit)])
    storage = memory_storage()
    offer = await agent.run(action["question"], storage=storage)
    assert offer.status == "pending" and seen == action["offered"] and previews == action["approved"]
    assert not writes
    await agent.run(storage=storage, action="approve", action_id=offer.action_id)
    assert writes == action["approved"] and hooks == [0, 1]


async def main():
    other = plugin("other2", lambda _: None)
    for plugins in (
        [other, deepcopy(other)],
        [SimpleNamespace(id=other.id)],
        [AgentPlugin(id=other.id, hooks=None)],
        [plugin(other.id, True)],
        *([plugin(name, lambda _: None)] for name in fixtures["invalidIds"]),
    ):
        with TestCase().assertRaises(TypeError):
            Agent(SimpleNamespace(generate=lambda *a, **kw: None), plugins=plugins)

    pair = fixtures["cases"][0]
    baseline = await journey(pair, [])
    noop = await journey(pair, [other, AgentPlugin(id="empty", hooks=AgentHooks())])
    assert json.dumps(noop) == json.dumps(baseline)
    await check_snapshots()
    await check_definitions()
    await check_composition(pair, baseline)
    await check_failures(pair)
    await check_access()
    await check_budget()
    await check_structured()
    await check_async_schema()
    await check_model_arguments()
    await check_action()


if __name__ == "__main__":
    asyncio.run(main())
