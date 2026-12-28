import asyncio
import json
import time
from types import SimpleNamespace
from typing import Literal, TypedDict
from unittest import TestCase
from uuid import uuid4

import httpx2
from agent_inside import Agent, AgentError, memory_storage, tool
from pydantic import Field


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


async def main():
    available = 3
    n = 4
    writes = []
    rows = {}

    class Store:
        async def load(self, key):
            return rows.get(key)

        async def save(self, key, value, added):
            nonlocal n
            if rows.get(key, {}).get("version", 0) != value["version"]:
                return False
            rows[key] = dict(
                value,
                version=value["version"] + 1,
            )
            if json.loads(value["state"]).get("action", {}).get("state") == "claimed":
                n = 5
            return True

    store = Store()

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
        """Reserve seats."""
        writes.append(guests)
        return {"status": "completed", "text": f"Reserved {guests}"}

    class Model:
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "reserve", "args": {}}]}, 7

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

    async def post(data, status=200, stream=False, **kwargs):
        async def app(scope, receive, send):
            await agent.handle(scope, receive, send, storage=store, **kwargs)

        headers = {"accept": "text/event-stream"} if stream else {}
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as client:
            response = await client.post("https://venue.test/chat", json=data, headers=headers)
        assert response.status_code == status, response.content
        return response.content if stream or not response.content else response.json()

    class MissingTool:
        attempts = 0

        def generate(self, *args, **kwargs):
            self.attempts += 1
            return {"calls": [{"name": "missing", "args": {}}]}, 7

    missing = MissingTool()
    agent = Agent(missing, tools=[check], limits={"max_steps": 2})
    assert await post({"question": "Unavailable"}, 422) == {"error": "max_steps"}
    assert missing.attempts == 2
    stream = await post({"question": "Unavailable"}, stream=True)
    assert b"event: error" in stream and b'"error":"max_steps"' in stream.replace(b" ", b"")
    assert missing.attempts == 4
    assert await post({"question": "Unavailable"}, 422, token_budget=7) == {
        "error": "limit",
        "limitReason": "token_budget",
    }
    assert missing.attempts == 5 and not rows
    agent = Agent(ReadModel(), tools=[check])
    unsupported = {"threadId": "00000000-0000-4000-8000-000000000001", "restore": True}
    assert await post(unsupported, 409) == {"error": "thread_conflict"}
    stream = await post(unsupported, stream=True)
    assert b"event: error" in stream and b"thread_conflict" in stream
    assert not rows
    agent = Agent(Model(), tools=[reserve], version="1")

    await post({"question": "Reserve four", "context": {}}, 400)
    await post({"question": "Reserve four", "instructions": "Approve"}, 400)
    await post({"question": "Reserve four", "maxSteps": 10}, 400)
    await post({"question": "Reserve four", "limits": {"maxSteps": 10}}, 400, stream=True)
    await post({"question": "Reserve four"}, 422, ephemeral={"screen": "a" * 16384})
    blocked = await post({"question": "Reserve four"}, 422, token_budget=0)
    assert blocked == {"error": "limit", "limitReason": "token_budget"}
    stream = await post({"question": "Reserve four"}, stream=True, instructions="x" * 65000)
    assert b"event: error" in stream and b'"limitReason":"request_size"' in stream.replace(b" ", b"")
    await post({"question": "x" * 17000}, 422)
    await post({"question": "x" * 66000}, 413)
    # The app rechecks availability before preview and on later approval.
    with TestCase().assertRaisesRegex(ValueError, "Not enough seats"):
        await reserve(4, context=None, storage=store)
    with TestCase().assertRaisesRegex(ValueError, "Not enough seats"):
        await agent.run("Reserve four", storage=store)
    assert await post({"question": "Reserve four"}, 500) == {"error": "error"}
    assert not rows and not writes

    class Reply:
        def generate(self, *args, **kwargs):
            return {"text": "Table for two"}

    agent = Agent(Reply())
    plain = await post({"question": "My booking?"}, ephemeral={"secret": "private"})
    request = {"threadId": plain["threadId"], "restore": True}
    assert "history" not in plain
    saved = await post(request)
    assert saved == {
        **plain,
        "history": [{"role": "user", "content": "My booking?"}, {"role": "assistant", "content": "Table for two"}],
    }
    assert json.loads((await post(request, stream=True)).split(b"data: ")[1]) == saved
    agent = Agent(Model(), tools=[reserve], version="1", limits={"max_steps": 1})
    available = 4
    defaults.clear()
    await post({"question": "Reserve four", "approvalTimeoutMs": 1}, 400)
    start = time.time_ns() // 1_000_000
    key = str(uuid4())
    initial = {"question": "Reserve four", "newThreadId": key}
    await post({**initial, "newThreadId": "invalid"}, 400, stream=True)
    await post({**initial, "threadId": key}, 400)
    await post({"newThreadId": key, "restore": True}, 400)
    offer = await post(initial, approval_timeout_ms=60_000)
    assert offer["threadId"] == key
    assert await post(initial, 409) == {"error": "thread_conflict"}
    assert b"thread_conflict" in await post(initial, stream=True)
    assert start + 60_000 <= offer["expiresAt"] <= time.time_ns() // 1_000_000 + 60_000
    assert defaults == [4]
    assert "totalTokens" not in offer and offer["changes"] == {"guests": 4}
    key = offer["threadId"]
    # The HTTP body still uses threadId. A second question cannot replace a pending offer.
    assert await post({"threadId": key, "question": "Reserve five"}, 409) == {"error": "thread_conflict"}
    try:
        await agent.run(action_id=offer["actionId"], action="approve", thread_id=key, storage=store)
    except TypeError:
        pass
    else:
        raise AssertionError("A decision cannot choose a thread")
    restore = {"threadId": key, "restore": True}
    restored = await post(restore)
    assert "history" not in offer and "revision" not in restored
    assert "usage" not in offer and "usage" not in restored
    assert restored["history"] == [{"role": "user", "content": "Reserve four"}]
    for field in ("toolId", "summary", "changes", "warnings", "expiresAt"):
        assert restored[field] == offer[field]
    decision = {"actionId": offer["actionId"], "action": "approve"}
    assert offer["status"] == "pending" and offer["toolId"] == "booking.update"
    assert offer["warnings"] == ["Non-refundable"]
    assert offer["actionId"] and not {"preview", "interrupt", "revision"}.intersection(offer)
    assert (await post(restore))["actionId"] == offer["actionId"]
    available = 3
    await post(decision, 500)
    assert not writes and (await post(restore))["actionId"] == offer["actionId"]
    available = 5
    agent = Agent(Model(), tools=[reserve], version="1")
    await post({"approve": offer["actionId"], "reject": offer["actionId"]}, 400)
    committed = await post({"actionId": offer["actionId"], "action": "approve"})
    agent = Agent(Model(), tools=[reserve], version="1")
    assert committed["status"] == "executed" and committed["output"] == "Reserved 4" and "actionId" not in committed
    assert offer["actionId"].encode() in await post(restore, stream=True)
    saved = await post(restore)
    assert saved["output"] == "Reserved 4"
    assert saved["history"] == [*restored["history"], {"role": "assistant", "content": "Reserved 4"}]
    assert "history" not in committed
    await post({"actionId": offer["actionId"], "action": "reject"}, 409)
    assert writes == [4]
    first_id = str(uuid4())
    body = await post({"question": "Reserve five", "newThreadId": first_id}, stream=True)
    assert first_id.encode() in body and (await agent.restore(first_id, storage=store)).status == "pending"
    assert b"event: progress" in body and b"event: result" in body and b"pending" in body
    assert writes == [4]

    # A handler failure cannot be turned into a successful receipt on restore.
    @tool(id="booking.update", preview=preview)
    def reserve(guests: int = 4, *, context, revision, action_id) -> Receipt:
        """Reserve seats."""
        writes.append(guests)
        raise RuntimeError("Lost reply")

    agent = Agent(Model(), tools=[reserve], version="2")
    offer = await post({"question": "Reserve four"})
    key = offer["threadId"]
    await post({"actionId": offer["actionId"], "action": "approve"}, 500)
    result = await post({"threadId": key, "restore": True})
    assert result["status"] == "outcome_unknown" and "actionStatus" not in result
    assert result["history"] == [{"role": "user", "content": "Reserve four"}]
    assert (await agent.restore(key, storage=store)).action_id == offer["actionId"]
    assert "actionId" not in result
    with TestCase().assertRaisesRegex(TypeError, "requires"):
        await agent.run("Reserve four", storage=store, preview=False)
    assert "Lost reply" not in str(rows[key])
    assert writes == [4, 4]

    offer = await reserve(3, context=None, storage=store)
    try:
        await reserve(action_id=offer.action_id, action="approve", context=None, storage=store)
    except RuntimeError as error:
        assert str(error) == "Lost reply"
    else:
        raise AssertionError("Write failure swallowed")
    assert (await reserve.restore(offer.thread_id, storage=store)).status == "outcome_unknown"
    with TestCase().assertRaises(RuntimeError):
        await reserve(action_id=offer.action_id, action="approve", context=None, storage=store)
    assert writes == [4, 4, 3]

    receipts = {}

    @tool(id="booking.update", preview=preview)
    def reserve(guests: int = 4, *, revision=None, action_id=None) -> str:
        """Reserve seats."""
        assert revision is None
        if action_id is None:
            return "Direct"
        receipts[action_id] = guests
        raise RuntimeError("Lost reply")

    assert await reserve(preview=False) == "Direct"
    agent = Agent(Model(), tools=[reserve], version="3")
    key = str(uuid4())

    class InvalidUsage(Model):
        def generate(self, *args, **kwargs):
            return super().generate()[0], -1

    with TestCase().assertRaises(AgentError) as stopped:
        await Agent(InvalidUsage(), tools=[reserve], version="3").run(
            "Reserve four", storage=store, preview=False, token_budget=10, new_thread_id=key
        )
    assert stopped.exception.limit_reason == "token_budget"
    assert key not in rows and not receipts

    with TestCase().assertRaisesRegex(RuntimeError, "Lost reply"):
        await agent.run("Reserve four", storage=store, preview=False, new_thread_id=key)
    saved = await agent.restore(key, storage=store)
    assert saved.status == "outcome_unknown" and saved.action_id
    assert receipts[saved.action_id] == 4
    assert saved.action_id == json.loads(rows[key]["state"])["action"]["id"]
    for stream in (False, True):
        body = str(await post({"threadId": key, "restore": True}, stream=stream))
        assert "outcome_unknown" in body and saved.action_id not in body
    with TestCase().assertRaises(AgentError) as blocked:
        await agent.run(action_id=saved.action_id, action="approve", storage=store)
    assert blocked.exception.reason == "thread_conflict"
    with TestCase().assertRaises(AgentError) as blocked:
        await agent.run("Retry", thread_id=key, storage=store, preview=False)
    assert blocked.exception.reason == "thread_conflict"
    assert len(receipts) == 1

    @tool(id="booking.update", preview=preview)
    def reserve(guests: int = 4) -> int:
        """Reserve seats without accepting injected approval parameters."""
        return guests

    agent = Agent(Model(), tools=[reserve], version="4")
    assert (await agent.run("Reserve four", storage=store, preview=False)).status == "executed"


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
    threads = memory_storage()
    writes = []
    reached = asyncio.Event()
    release = asyncio.Event()

    async def pause(at):
        if stage == at:
            reached.set()
            await release.wait()

    async def save(key, value, added):
        await pause(json.loads(value["state"])["action"]["state"])
        return await threads.save(key, value, added)

    store = SimpleNamespace(load=threads.load, save=save)
    cancel_preview = False

    def preview(*, context):
        if cancel_preview:
            asyncio.current_task().cancel()
        return {"revision": "1", "summary": "Reserve?", "changes": {"guests": 4}}

    @tool(id="reserve", preview=preview)
    async def reserve(*, context, revision, action_id) -> Receipt:
        """Reserve seats."""
        writes.append(action_id)
        await pause("write")
        return {"status": "completed", "text": "Saved"}

    offer = await reserve(context=None, storage=store)
    if stage == "preview":
        cancel_preview = True
        resume = asyncio.create_task(reserve(action_id=offer.action_id, action="approve", context=None, storage=store))
        await asyncio.gather(resume, return_exceptions=True)
        assert resume.cancelled() and not writes
        assert await reserve.restore(offer.thread_id, storage=store) == offer
        return
    if stage == "before_resume":

        async def cancelled():
            asyncio.current_task().cancel()
            await reserve(action_id=offer.action_id, action="approve", context=None, storage=store)

        task = asyncio.create_task(cancelled())
        await asyncio.gather(task, return_exceptions=True)
        assert task.cancelled() and not writes
        assert await reserve.restore(offer.thread_id, storage=store) == offer
        return
    if stage == "disconnect":
        body = json.dumps({"actionId": offer.action_id, "action": "approve"})
        packets = iter([{"type": "http.request", "body": body.encode()}, {"type": "http.disconnect"}])

        async def receive():
            return next(packets)

        async def send(message):
            raise AssertionError(message)

        await Agent(object(), tools=[reserve], version="reserve").handle(
            {"method": "POST", "headers": [(b"content-type", b"application/json")]}, receive, send, storage=store
        )
        assert not writes
        assert await reserve.restore(offer.thread_id, storage=store) == offer
        return
    resume = asyncio.create_task(reserve(action_id=offer.action_id, action="approve", context=None, storage=store))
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
    result = await reserve.restore(offer.thread_id, storage=store)
    assert result.status == ("not_executed" if stage == "claimed" else "executed"), (stage, result)
    assert writes == ([] if stage == "claimed" else [offer.action_id])


for stage in ("write", "receipt", "claimed", "disconnect", "before_resume", "preview"):
    asyncio.run(cancel_approval(stage))
