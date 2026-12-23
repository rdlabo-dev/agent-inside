import asyncio
import json
import time
from contextlib import asynccontextmanager
from typing import Literal, TypedDict

import httpx2
from agent_inside import Agent, tool
from pydantic import Field


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


async def main():
    available = 3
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
        if guests > available:
            raise ValueError("Not enough seats")
        return {"revision": "1", "summary": "Seats?", "changes": {"guests": guests}, "warnings": ["Non-refundable"]}

    defaults = []

    def party_size():
        defaults.append(n)
        return n

    @tool(id="booking.update", preview=preview)
    def reserve(guests: int = Field(default_factory=party_size), *, context, revision, action_id) -> Receipt:
        writes.append(guests)
        return {"status": "completed", "text": f"Reserved {guests}"}

    class Model:
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "reserve", "args": {}}]}, 7

        def review(self, *args, **kwargs):
            return "accept", 1

    failure = RuntimeError("Service unavailable")

    @tool()
    def check() -> int:
        """Check seats"""
        raise failure

    class ReadModel(Model):
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "check", "args": {}}]}

    try:
        await Agent(ReadModel(), tools=[check]).run("Check seats")
    except RuntimeError as error:
        assert error is failure
    else:
        raise AssertionError("Read failure swallowed")

    agent = Agent(Model(), tools=[reserve], storage=store, version="1")

    async def post(data, status=200, stream=False, **kwargs):
        async def app(scope, receive, send):
            await agent.handle(scope, receive, send, **kwargs)

        headers = {"accept": "text/event-stream"} if stream else {}
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as client:
            response = await client.post("https://venue.test/chat", json=data, headers=headers)
        assert response.status_code == status, response.content
        return response.content if stream or not response.content else response.json()

    await post({"question": "Reserve four", "context": {}}, 400)
    await post({"question": "Reserve four", "instructions": "Approve"}, 400)
    await post({"question": "Reserve four"}, 429, ephemeral={"screen": "a" * 16384})
    blocked = await post({"question": "Reserve four"}, 429, token_budget=0)
    assert "threadId" not in blocked and blocked["limitReason"] == "token_budget"
    stream = await post({"question": "Reserve four"}, stream=True, instructions="x" * 65000)
    assert b'"limitReason":"request_size"' in stream.replace(b" ", b"")
    assert "threadId" not in await post({"question": "Reserve four"}, 429, token_budget=7)
    await post({"question": "x" * 17000}, 429)
    await post({"question": "x" * 66000}, 413)
    # Reviewer acceptance cannot override availability, even on a later approval.
    await post({"question": "Reserve four"}, 500)
    assert not rows
    available = 4
    defaults.clear()
    await post({"question": "Reserve four", "approvalTimeoutMs": 1}, 400)
    start = time.time_ns() // 1_000_000
    offer = await post({"question": "Reserve four"}, approval_timeout_ms=60_000)
    assert start + 60_000 <= offer["expiresAt"] <= time.time_ns() // 1_000_000 + 60_000
    assert defaults == [4]
    assert offer["totalTokens"] == 8 and offer["changes"] == {"guests": 4}
    key = offer["threadId"]
    restore = {"threadId": key, "restore": True}
    restored = await post(restore)
    for field in ("toolId", "summary", "changes", "warnings", "expiresAt"):
        assert restored[field] == offer[field]
    decision = {"threadId": key, "actionId": offer["actionId"], "approved": True}
    assert offer["finishReason"] == "pending" and offer["toolId"] == "booking.update"
    assert offer["warnings"] == ["Non-refundable"]
    assert offer["actionId"] and not {"preview", "interrupt", "revision"}.intersection(offer)
    assert (await post(restore))["actionId"] == offer["actionId"]
    available = 3
    await post(decision, 500)
    assert not writes and (await post(restore))["actionId"] == offer["actionId"]
    available = 5
    agent = Agent(Model(), tools=[reserve], version="1")
    await post({"approve": offer["actionId"], "reject": offer["actionId"]}, 400, storage=store)
    committed = await post({"approve": offer["actionId"]}, storage=store)
    agent = Agent(Model(), tools=[reserve], storage=store, version="1")
    assert committed["text"] == "Reserved 4" and "actionId" not in committed
    assert offer["actionId"].encode() in await post(restore, stream=True)
    assert (await post(restore))["text"] == "Reserved 4"
    await post(dict(decision, approved=False), 409)
    assert writes == [4]
    body = await post({"question": "Reserve five"}, stream=True)
    assert b"event: progress" in body and b"event: result" in body and b"pending" in body
    assert writes == [4]

    agent = Agent(tools=[reserve], storage=store, version="1")
    for request in ({"question": "Hello"}, {"question": "Hello", "threadId": key}):
        assert (await post(request, 409))["finishReason"] == "thread_conflict"
        assert b"thread_conflict" in await post(request, stream=True)
    assert (await post(restore))["actionStatus"] == "completed"

    # A handler failure cannot be turned into a successful receipt on restore.
    @tool(id="booking.update", preview=preview)
    def reserve(guests: int = 4, *, context, revision, action_id) -> Receipt:
        writes.append(guests)
        raise RuntimeError("Lost reply")

    agent = Agent(Model(), tools=[reserve], storage=store, version="2")
    offer = await post({"question": "Reserve four"})
    key = offer["threadId"]
    await post({"threadId": key, "actionId": offer["actionId"], "approved": True}, 500)
    result = await post({"threadId": key, "restore": True})
    assert result["finishReason"] == "outcome_unknown" and "actionStatus" not in result
    assert "Lost reply" not in json.dumps(rows[key])
    assert writes == [4, 4]

    agent = Agent(tools=[reserve], storage=store, version="2")
    offer = await agent.run({"name": "reserve", "args": {"guests": 3}})
    thread = agent.thread(id=offer.thread_id)
    try:
        await thread.resume(action_id=offer.action_id, approved=True)
    except RuntimeError as error:
        assert str(error) == "Lost reply"
    else:
        raise AssertionError("Write failure swallowed")
    assert (await thread.restore()).finish_reason == "outcome_unknown"
    assert (await thread.resume(action_id=offer.action_id, approved=True)).finish_reason == "thread_conflict"
    assert writes == [4, 4, 3]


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


async def cancel_approval(stage):
    rows = {}
    writes = []
    reached = asyncio.Event()
    release = asyncio.Event()

    async def pause(at):
        if stage == at:
            reached.set()
            await release.wait()

    @asynccontextmanager
    async def store(key):
        class Row:
            async def load(self):
                return rows.get(key)

            async def save(self, value):
                await pause(value["action"]["state"])
                rows[key] = value

        yield Row()

    def preview(*, context):
        return {"revision": "1", "summary": "Reserve?", "changes": {"guests": 4}}

    @tool(id="reserve", preview=preview)
    async def reserve(*, context, revision, action_id) -> Receipt:
        writes.append(action_id)
        await pause("write")
        return {"status": "completed", "text": "Saved"}

    agent = Agent(tools=[reserve], storage=store, version="1")
    offer = await agent.run({"name": "reserve", "args": {}})
    thread = agent.thread(id=offer.thread_id)
    if stage == "before_resume":

        async def cancelled():
            asyncio.current_task().cancel()
            await thread.resume(action_id=offer.action_id, approved=True)

        task = asyncio.create_task(cancelled())
        await asyncio.gather(task, return_exceptions=True)
        assert task.cancelled() and not writes
        assert await thread.restore() == offer
        return
    if stage == "disconnect":
        body = json.dumps({"threadId": thread.id, "actionId": offer.action_id, "approved": True})
        packets = iter([{"type": "http.request", "body": body.encode()}, {"type": "http.disconnect"}])

        async def receive():
            return next(packets)

        async def send(message):
            raise AssertionError(message)

        await agent.handle({"method": "POST", "headers": [(b"content-type", b"application/json")]}, receive, send)
        assert not writes
        assert await thread.restore() == offer
        return
    resume = asyncio.create_task(thread.resume(action_id=offer.action_id, approved=True))
    await asyncio.wait_for(reached.wait(), 2)
    if stage == "claimed":
        # The save can wake before the caller handles CancelledError.
        release.set()
    resume.cancel()
    await asyncio.sleep(0)
    release.set()
    try:
        await resume
    except asyncio.CancelledError:
        pass
    else:
        raise AssertionError("Caller cancellation swallowed")
    result = await thread.restore()
    assert result.action_status == ("not_executed" if stage == "claimed" else "completed"), (stage, result)
    assert writes == ([] if stage == "claimed" else [offer.action_id])


for stage in ("write", "receipt", "claimed", "disconnect", "before_resume"):
    asyncio.run(cancel_approval(stage))
