"""Run the shared synthetic requests against the public installed Python distribution."""

import asyncio
import json
import sys
from contextvars import ContextVar
from pathlib import Path
from typing import TypedDict
from uuid import uuid4

from agent_inside import Agent, memory_storage, tool
from agent_inside.mcp import register_tools
from mcp import Client
from mcp.server import Server
from packing import packing_note
from purpose import box_count
from rules import packing_request
from shop import shop_request

capture = ContextVar("capture")
pack_size: ContextVar[int | None] = ContextVar("pack_size", default=None)
marker = "private-service-only"
followup = "--local" in sys.argv
strategies = ["none", "bound", "synonym", "local"] if followup else ["none", "six", "bound", "scoped", "mutable"]
rows = json.loads(Path(__file__).with_name("examples.json").read_text())
purpose = "--purpose" in sys.argv
if purpose:
    strategies = ["none", "stocktake", "dispatch", "screen", "blind", "stale"]
    rows = json.loads(Path(__file__).with_name("purpose.json").read_text())
elif followup:
    rows.extend(json.loads(Path(__file__).with_name("local.json").read_text()))
output, initial, unmodified = [], {}, {}


class Stock(TypedDict):
    bottles: int | None
    confirmed: bool


def facts(item):
    return {"bottles": item[1], "confirmed": item[2]}


def service(row, wait=None, revoke=False):
    return dict(allowed=True, marker=marker, calls=[], items=row["items"], wait=wait, revoke=revoke)


@tool(enabled=lambda context: context["allowed"])
async def stock(sku: str, *, context) -> Stock:
    """Look up stock in bottles by SKU."""
    item = next(record for record in context["items"] if record[0] == sku)
    context["calls"].append(sku)
    if context["wait"]:
        await context["wait"]()
    if context["revoke"]:
        context["allowed"] = False
    return {**facts(item), "sourceInternal": marker}


class Model:
    async def generate(self, text, **options):
        trace = capture.get()
        skus = trace["skus"]
        # The transport is absent. Compare the actual question, history, tools and other SDK options.
        raw = json.dumps([text, options], ensure_ascii=False, separators=(",", ":"))
        assert marker not in raw
        trace["packets"].append(raw)
        parts = [entry for entry in options["history"] if "call" in entry]
        if len(trace["packets"]) == 1:
            assert not parts
            return {"calls": [{"name": "stock", "args": {"sku": sku}} for sku in skus]}
        assert len(trace["packets"]) == 2
        assert len(parts) == len(skus)
        for index, part in enumerate(parts):
            value = part["result"]
            if isinstance(value, str):
                record, *lines = value.split("\n")
                trace["delivered"].append(json.loads(record))
                trace["notes"].extend({"index": index, "text": line} for line in lines)
            else:
                trace["delivered"].append(value)
        return {"text": "ok"}


async def send(agent, method, row, context, storage, thread):
    question = row["question"]
    opts = dict(context=context, storage=storage, new_thread_id=thread)
    if method == "run":
        return (await agent.run(question, **opts)).output
    if method == "stream":
        turn = agent.stream(question, **opts)
        events = [event async for event in turn.stream]
        assert sum(e.get("stage") == "generate" for e in events) == 2
        return (await turn.result).output
    payload = json.dumps({"question": question, "newThreadId": thread}).encode()
    packets = asyncio.Queue()
    packets.put_nowait({"type": "http.request", "body": payload})
    sent = []

    async def emit(packet):
        sent.append(packet)

    request = {"type": "http", "method": "POST", "headers": [(b"content-type", b"application/json")]}
    await agent.handle(request, packets.get, emit, context=context, storage=storage)
    assert sent[0]["status"] == 200
    return json.loads(b"".join(packet["body"] for packet in sent[1:]))["output"]


def client(strategy):
    agents = {}
    model = Model()
    shared = None

    def for_setting(row):
        if purpose:
            stale = {"stocktake": "dispatch", "dispatch": "stocktake"}
            screen = {
                "screen": row["view"],
                "blind": None,
                "stale": stale.get(row["view"]),
                "stocktake": "stocktake",
                "dispatch": "dispatch",
            }.get(strategy)
            if screen not in agents:
                plugins = [] if strategy == "none" else [box_count(screen)]
                agents[screen] = Agent(model, tools=[stock], plugins=plugins)
            return agents[screen]
        size = row["size"]
        case_size = row.get("caseSize", size)
        key = (size, case_size) if strategy == "local" else size if strategy in ("bound", "synonym") else None
        if key not in agents:

            def box_size():
                if strategy == "six":
                    return 6
                if strategy == "bound":
                    return size
                if strategy == "scoped":
                    return pack_size.get()
                return shared

            def select(question):
                if strategy == "local":
                    return shop_request(question, size, case_size)
                if strategy == "synonym":
                    return shop_request(question, size, size)
                return packing_request(question, box_size())

            plugins = [] if strategy == "none" else [packing_note(select)]
            agents[key] = Agent(model, tools=[stock], plugins=plugins)
        return agents[key]

    async def ask(row, run="serial", wait=None, method="run"):
        nonlocal shared
        shared = row.get("size")
        context = service(row, wait, run == "revoked")
        trace = dict(skus=[item[0] for item in row["items"]], packets=[], delivered=[], notes=[])
        storage, thread = memory_storage(), str(uuid4())
        agent = for_setting(row)
        token = capture.set(trace)
        setting = pack_size.set(row["size"]) if strategy == "scoped" else None
        try:
            result = await send(agent, method, row, context, storage, thread)
        except PermissionError:
            assert run == "revoked"
            assert len(trace["packets"]) == len(context["calls"]) == 1
            assert await storage.load(thread) is None
            return
        finally:
            if setting is not None:
                pack_size.reset(setting)
            capture.reset(token)
        assert run != "revoked" and result == "ok"
        assert len(trace["packets"]) == 2
        assert trace["delivered"] == [facts(item) for item in row["items"]]
        assert context["calls"] == [r[0] for r in row["items"]]
        saved = await storage.load(thread)
        expected = [{"name": "stock", "input": {"sku": r[0]}, "output": facts(r)} for r in row["items"]]
        assert saved["messages"][-1]["tools"] == expected
        assert marker not in str(saved) and "端数" not in str(saved)
        assert len(trace["notes"]) <= 1
        note = trace["notes"][0] if trace["notes"] else None
        if note:
            assert note["text"] not in str(saved)
        if not note:
            outcome = "missed" if row["want"] else "quiet"
        elif not row["want"]:
            outcome = "unwanted"
        elif note == {"index": row.get("index", 0), "text": row["want"]}:
            outcome = "correct"
        else:
            outcome = "wrong"
        key = method, row["id"]
        if strategy == "none" and key not in initial:
            initial[key], unmodified[key] = trace["packets"]
        assert trace["packets"][0] == initial[key]
        if not note:
            assert trace["packets"][1] == unmodified[key]
        output.append(
            dict(
                strategy=strategy,
                run=run,
                method=method,
                id=row["id"],
                note=note,
                outcome=outcome,
                calls=len(trace["packets"]),
                tools=len(context["calls"]),
                stored=len(expected),
                bytes=len(trace["packets"][1].encode()) - len(unmodified[key].encode()),
            )
        )

    return ask


async def check():
    for strategy in strategies:
        ask = client(strategy)
        for row in rows:
            await ask(row)
        for method in () if followup or purpose else ("run", "stream", "handle"):
            for run, pair in [
                ("gift-first", (0, 1)),
                ("warehouse-first", (1, 0)),
                ("unknown-last", (0, 2)),
                ("known-last", (2, 0)),
            ]:
                barrier = asyncio.Barrier(2)
                await asyncio.gather(*(ask(rows[i], run, barrier.wait, method) for i in pair))
        await ask(rows[0], "revoked")
        assert pack_size.get() is None
    for row in rows[1:3]:
        assert initial["run", rows[0]["id"]] == initial["run", row["id"]]
        assert unmodified["run", rows[0]["id"]] == unmodified["run", row["id"]]
    context = service(rows[0])
    original = facts(rows[0]["items"][0])
    assert await stock(sku="A", context=context) == original
    server = register_tools(Server("packing", version="1"), tools=[stock], context=lambda request: context)
    async with Client(server, mode="2026-07-28") as mcp:
        result = await mcp.call_tool("stock", {"sku": "A"})
        assert result.structured_content == original
        assert json.loads(result.content[0].text) == original
    context["allowed"] = False
    try:
        await stock(sku="A", context=context)
        raise AssertionError("Revoked call ran")
    except PermissionError:
        assert len(context["calls"]) == 2
    print(json.dumps(dict(output=output, revoked=len(strategies), direct=original, mcp=original), ensure_ascii=False))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Use Python without -O")
    asyncio.run(asyncio.wait_for(check(), timeout=60))
