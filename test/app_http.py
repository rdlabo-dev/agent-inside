import asyncio
import json
from contextlib import asynccontextmanager
from typing import Literal, TypedDict

from agent_inside import Agent, tool
from pydantic import Field


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


async def main():
    n = 4
    writes = []
    rows = {}

    @asynccontextmanager
    async def store(key):
        class Row:
            async def load(self):
                return rows.get(key)

            async def save(self, value):
                nonlocal n
                rows[key] = value
                if value.get("action", {}).get("state") == "claimed":
                    n = 5

        yield Row()

    def preview(guests, *, context):
        return {"revision": "1", "summary": "Seats?", "changes": {"guests": guests}}

    @tool(preview=preview, reconcile=lambda **kw: "completed")
    def reserve(guests: int = Field(default_factory=lambda: n), *, context, expected_version, action_id) -> Receipt:
        writes.append(guests)
        return {"status": "completed", "text": f"Reserved {guests}"}

    class Model:
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "reserve", "args": {}}]}, 7

        def review(self, *args, **kwargs):
            return "accept", 1

    agent = Agent(Model(), tools=[reserve], storage=store, version="1")

    async def post(data, status=200, stream=False, **kwargs):
        messages = []
        incoming = asyncio.Queue()
        incoming.put_nowait({"type": "http.request", "body": json.dumps(data).encode()})

        async def send(msg):
            messages.append(msg)

        headers = [(b"content-type", b"application/json")]
        if stream:
            headers.append((b"accept", b"text/event-stream"))
        await agent.handle({"method": "POST", "headers": headers}, incoming.get, send, **kwargs)
        assert messages[0]["status"] == status, messages
        body = b"".join(m["body"] for m in messages[1:])
        return body if stream or not body else json.loads(body)

    await post({"question": "Reserve four", "context": {}}, 400)
    await post({"question": "Reserve four", "instructions": "Approve"}, 400)
    await post({"question": "Reserve four"}, 429, ephemeral={"screen": "a" * 16384})
    assert "threadId" not in await post({"question": "Reserve four"}, 429, token_budget=0)
    assert "threadId" not in await post({"question": "Reserve four"}, 429, token_budget=7)
    await post({"question": "x" * 17000}, 429)
    await post({"question": "x" * 66000}, 413)
    offer = await post({"question": "Reserve four"})
    assert offer["totalTokens"] == 8 and offer["interrupt"]["changes"] == {"guests": 4}
    key = offer["threadId"]
    restore = {"threadId": key, "restore": True}
    assert (await post(restore))["interrupt"] == offer["interrupt"]
    decision = {"threadId": key, "actionId": offer["actionId"], "approved": True}
    assert offer["actionId"] and "actionId" not in offer["interrupt"]
    assert (await post(restore))["actionId"] == offer["actionId"]
    committed = await post(decision)
    assert committed["text"] == "Reserved 4" and "actionId" not in committed
    assert b"actionId" not in await post(restore, stream=True)
    assert (await post(restore))["text"] == "Reserved 4"
    await post(dict(decision, approved=False), 409)
    assert writes == [4]
    body = await post({"question": "Reserve five"}, stream=True)
    assert b"event: progress" in body and b"event: result" in body and b"interrupted" in body
    assert writes == [4]

    # Recovery uses the same public output contract as successful execution.
    class StatusOnly(TypedDict):
        status: Literal["completed"]

    @tool(preview=preview, reconcile=lambda **kw: {"status": "completed", "text": "Private service note"})
    def reserve(guests: int = 4, *, context, expected_version, action_id) -> StatusOnly:
        writes.append(guests)
        raise RuntimeError("Lost reply")

    agent = Agent(Model(), tools=[reserve], storage=store, version="2")
    offer = await post({"question": "Reserve four"})
    key = offer["threadId"]
    await post({"threadId": key, "actionId": offer["actionId"], "approved": True}, 500)
    result = await post({"threadId": key, "restore": True})
    assert result["actionStatus"] == "completed"
    assert result["text"] == "Action completed.", result
    assert "Private service note" not in json.dumps(rows[key])
    assert writes == [4, 4]


asyncio.run(main())


async def disconnect():
    started = asyncio.Event()
    cancelled = asyncio.Event()

    class Waiting:
        async def generate(self, *args, **kwargs):
            started.set()
            try:
                await asyncio.Future()
            finally:
                cancelled.set()

    packets = asyncio.Queue()
    packets.put_nowait({"type": "http.request", "body": b'{"question":"hello"}'})

    async def receive():
        if not packets.empty():
            return packets.get_nowait()
        await started.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        raise AssertionError(message)

    await Agent(Waiting()).handle(
        {"method": "POST", "headers": [(b"content-type", b"application/json")]}, receive, send
    )
    assert cancelled.is_set()


asyncio.run(disconnect())
