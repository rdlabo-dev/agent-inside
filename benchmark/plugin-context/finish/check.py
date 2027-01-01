import asyncio
import json
import sys
from pathlib import Path
from typing import TypedDict
from uuid import uuid4

from agent_inside import Agent, AgentError, memory_storage, tool
from packing import packing_note
from rules import packing_request, packing_text

main = sys.argv[1] == "main"
if not main:
    from answer import packing_answer

rows = json.loads(Path(__file__).with_name("examples.json").read_text())
model_text = "scripted response"
results = []


class Stock(TypedDict):
    bottles: int | None
    confirmed: bool


async def check(row, route, condition="ordinary"):
    sku, bottles, confirmed = row["items"][0]
    value = dict(bottles=bottles, confirmed=confirmed)
    thread = str(uuid4())
    storage = memory_storage()
    calls = reads = 0
    allowed = condition != "denied"
    answer = None
    requested_sku = received = None

    @tool(enabled=lambda context: allowed)
    def stock(sku: str) -> Stock:
        """Look up stock in bottles by SKU."""
        nonlocal reads, allowed, requested_sku, received
        assert allowed
        reads += 1
        if condition == "revoked":
            allowed = False
        requested_sku = sku
        received = value if sku == row["items"][0][0] else dict(bottles=None, confirmed=False)
        return received

    class Model:
        async def generate(self, text, **options):
            nonlocal calls
            calls += 1
            if calls == 1:
                return {"calls": [{"name": "stock", "args": {"sku": sku}}]}, 3
            return {"text": model_text}, 3

    if route == "ui":
        choice = packing_request(row["question"], row["size"])
        if choice:
            try:
                result = stock(sku=choice[0])
                if allowed:
                    answer = packing_text(result, choice[1])
            except PermissionError:
                assert not allowed
        kind = "app" if answer else "clarify" if allowed else "denied"
        assert answer == (row["want"] if allowed else None)
        assert await storage.load(thread) is None
        assert reads == (1 if choice and condition != "denied" else 0)
    else:
        plugin = (
            packing_note(lambda q: packing_request(q, row["size"])) if route == "note" else packing_answer(row["size"])
        )
        agent = Agent(Model(), tools=[stock], plugins=[plugin])
        if condition == "denied":
            try:
                result = await agent.run(row["question"], storage=storage, new_thread_id=thread)
                kind = "model"
                answer = result.output
                assert answer == model_text
                assert result.usage.requests == calls
                assert (await agent.restore(thread, storage=storage)).output == answer
            except PermissionError:
                assert not allowed
                kind = "rejected"
            assert reads == 0
        elif condition != "ordinary":
            try:
                await agent.run(
                    row["question"],
                    storage=storage,
                    new_thread_id=thread,
                    **({"token_budget": 3} if condition == "budget" else {}),
                )
                raise AssertionError("Unexpected completion")
            except PermissionError:
                assert condition == "revoked"
            except AgentError as e:
                assert condition == "budget" and (e.limit_reason or e.reason) == "token_budget"
            assert await storage.load(thread) is None
            assert calls == 1
            kind = condition
        else:
            reply = await agent.run(row["question"], storage=storage, new_thread_id=thread)
            restored = await agent.restore(thread, storage=storage)
            direct = route == "answer" and row["want"] is not None
            answer = reply.output
            assert answer == restored.output == (row["want"] if direct else model_text)
            assert restored.usage.requests == 0
            assert reads == 1
            assert calls == reply.usage.requests == (1 if direct else 2)
            assert reply.usage.total_tokens == calls * 3
            messages = (await storage.load(thread))["messages"]
            assert [m["content"] for m in messages] == [row["question"], answer]
            assert messages[1]["tools"] == [dict(name="stock", input={"sku": sku}, output=value)]
            kind = "plugin" if direct else "model"
    store = await storage.load(thread)
    saved_messages = store["messages"] if store else []
    stored = sum(len(message.get("tools", [])) for message in saved_messages)
    if not allowed:
        assert "端数" not in str(store)
        assert stored == 0
    if kind in ("model", "plugin"):
        assert [message["content"] for message in saved_messages] == [row["question"], answer]
    else:
        assert not saved_messages
    results.append(
        dict(
            id=row["id"],
            route=route,
            condition=condition,
            calls=calls,
            reads=reads,
            kind=kind,
            requestedSku=requested_sku,
            bottles=received["bottles"] if received else None,
            confirmed=received["confirmed"] if received else None,
            messages=len(saved_messages),
            stored=stored,
            answer=answer,
        )
    )


async def run():
    for route in ["ui", "note"] if main else ["ui", "note", "answer"]:
        for name in ["gift", "wholesale", "explicit", "unknown", "estimate", "wrong-item"]:
            await check(next(r for r in rows if r["id"] == name), route)
        for condition in ["denied", "revoked", *([] if route == "ui" else ["budget"])]:
            await check(rows[0], route, condition)
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Use Python without -O")
    asyncio.run(run())
