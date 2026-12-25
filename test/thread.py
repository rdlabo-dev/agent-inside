import asyncio
import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock

from agent_inside import Agent, AgentError, memory_storage
from agent_inside.providers import chat
from agent_inside.redis import redis_storage


async def create(*, model, messages):
    history = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(history) if history else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


async def check_compression():
    prompts = []
    notes = {"summary": "Terrace declined", "goals": [{"goal": "Dinner", "constraints": ["four guests"]}]}

    async def reply(*, model, messages):
        prompts.append(messages)
        text = json.dumps(notes) if messages[-1]["content"].startswith("{") else "OK"
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text, tool_calls=[]))])

    agent = Agent(chat(reply, model="offline"))
    storage = memory_storage()
    thread_id = None
    for i in range(41):
        result = await agent.run(
            f"Topic {i}".ljust(335, "."), thread_id=thread_id, storage=storage, ephemeral={"view": "private screen"}
        )
        thread_id = result.thread_id
        assert result.output == "OK"
    saved = await agent.restore(thread_id, storage=storage)
    assert len(prompts) == 41 and len(saved.history) == 80
    assert saved.history[0]["content"] == "Topic 1".ljust(335, ".") and "Terrace" not in str(saved.history)
    await agent.run("Change dinner to three", thread_id=thread_id, storage=storage)
    assert len(prompts[-2]) == 2
    assert "private screen" not in str(prompts[-2])
    assert json.loads(prompts[-2][-1]["content"])["dialogue"][0] == ["Topic 0".ljust(335, "."), "OK"]
    row = await storage.load(thread_id)
    assert row["messages"][-1]["message_id"] == 84 and row["version"] == 42
    assert row["compression"] == {"message_id": 42, **notes}
    assert row["messages"][0]["message_id"] == 43
    assert (await agent.restore(thread_id, storage=storage)).history[0]["content"] == "Topic 21".ljust(335, ".")
    assert len(prompts) == 43 and json.loads(prompts[-1][2]["content"]) == notes
    assert prompts[-1][-1]["content"] == "Change dinner to three"

    # An incomplete optional summary from a custom store leaves the original dialogue usable.
    del row["compression"]["goals"]
    damaged = SimpleNamespace(load=AsyncMock(return_value=row))
    assert await agent.restore(thread_id, storage=damaged) == await agent.restore(thread_id, storage=storage)

    # Cancellation during compression leaves the answer intact.
    started = asyncio.Event()

    async def wait_for_cancel(*, model, messages):
        if messages[-1]["content"].startswith("{"):
            started.set()
            await asyncio.Event().wait()
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Saved", tool_calls=[]))])

    interrupted = Agent(chat(wait_for_cancel, model="offline"))
    first = await interrupted.run("a" * 9000, storage=storage)
    await interrupted.run("b" * 9000, thread_id=first.thread_id, storage=storage)
    task = asyncio.create_task(interrupted.run("next", thread_id=first.thread_id, storage=storage))
    await asyncio.wait_for(started.wait(), timeout=3)
    task.cancel()
    with TestCase().assertRaises(asyncio.CancelledError):
        await task
    recovered = await asyncio.wait_for(interrupted.restore(first.thread_id, storage=storage), timeout=3)
    assert recovered.history[0]["content"] == "b" * 9000
    assert recovered.output == "Saved"

    # Cancelling a stream during compression leaves the saved thread untouched.
    stream_started = asyncio.Event()

    async def wait_for_stream_cancel(*, model, messages):
        if messages[-1]["content"].startswith("{"):
            stream_started.set()
            await asyncio.Event().wait()
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Blocked", tool_calls=[]))])

    blocked = Agent(chat(wait_for_stream_cancel, model="offline"))
    first = await blocked.run("a" * 9000, storage=storage)
    await blocked.run("b" * 9000, thread_id=first.thread_id, storage=storage)
    before = await storage.load(first.thread_id)

    streamed = blocked.stream("next", thread_id=first.thread_id, storage=storage)
    try:
        async for event in streamed.stream:
            if event["type"] == "progress" and event["stage"] == "compress":
                await asyncio.wait_for(stream_started.wait(), timeout=3)
                break
    finally:
        await streamed.close()
    with TestCase().assertRaises(asyncio.CancelledError):
        await streamed.result
    assert await storage.load(first.thread_id) == before
    saved = await blocked.restore(first.thread_id, storage=storage)
    assert saved.history[0]["content"] == "b" * 9000
    assert saved.output == "Blocked"


def snapshot(state, version):
    return dict(state=state, version=version, messages=[])


async def check_redis():
    class Client:
        async def eval(self, script, count, key, *args):
            assert script and count == 1 and key == "guest:one"
            if not args:
                return [
                    b'{"state":"first","version":1,"messages":[],"compression":{"messageId":2,"summary":"unfinished"}}',
                    b"1",
                ]
            assert args[0] == "1" and json.loads(args[1])["state"] == "second"
            return 0

    for invalid in (None, False, {}):
        with TestCase().assertRaises(TypeError):
            redis_storage(Client(), prefix=invalid)
    store = redis_storage(Client(), prefix="guest")
    assert await store.load("one") == snapshot("first", 1)
    assert not await store.save("one", snapshot("second", 1), [])

    invalid_client = SimpleNamespace(eval=AsyncMock(return_value=None))
    with TestCase().assertRaises(TypeError):
        await redis_storage(invalid_client).save("one", snapshot("second", 1), [])


async def main():
    await check_compression()
    agent = Agent(chat(create, model="offline"))
    await check_redis()
    a, b = memory_storage(), memory_storage()
    assert await a.save("one", snapshot("first", 0), [])
    assert not await a.save("one", snapshot("duplicate", 0), [])
    assert await a.save("one", snapshot("second", 1), [])
    assert not await a.save("one", snapshot("stale", 1), [])
    assert await a.load("one") == snapshot("second", 2)
    reply = await agent.run("Private question")
    assert reply.status == "completed" and reply.output == "How many guests?" and reply.thread_id is None
    assert not {"text", "action_status", "finish_reason", "total_tokens", "limit_reason"}.intersection(vars(reply))
    first, other = await asyncio.gather(agent.run("Table", storage=a), agent.run("Birthday", storage=b))
    reopened = await Agent(object()).restore(first.thread_id, storage=a)
    assert reopened.thread_id == first.thread_id and reopened.status == "completed"
    assert reopened.output == first.output
    assert reopened.history == [
        {"role": "user", "content": "Table"},
        {"role": "assistant", "content": "How many guests?"},
    ]
    with TestCase().assertRaises(AgentError):
        await agent.restore(first.thread_id, storage=b)
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.run("Four", thread_id=first.thread_id, storage=b)
    assert conflict.exception.reason == "thread_conflict"
    assert "Restore" in str(conflict.exception)
    assert (await a.load(first.thread_id))["version"] == 1
    assert (await agent.run("Four", thread_id=first.thread_id, storage=a)).output == "Table/How many guests?"
    assert (await agent.run("Four", thread_id=other.thread_id, storage=b)).output == "Birthday/How many guests?"
    dinner = await agent.run("Table for four?", storage=a)
    six = await agent.run("What about six?", thread_id=dinner.thread_id, storage=a)
    recall = await agent.run("How many did I ask for first?", thread_id=dinner.thread_id, storage=a)
    assert recall.output == "Table for four?/How many guests?/What about six?/Table for four?/How many guests?"
    saved = await agent.restore(dinner.thread_id, storage=a)
    assert [message["content"] for message in saved.history] == [
        "Table for four?",
        dinner.output,
        "What about six?",
        six.output,
        "How many did I ask for first?",
        recall.output,
    ]
    assert await a.save(first.thread_id, snapshot("", 2), [])
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", thread_id=first.thread_id, storage=a)
    assert (await a.load(first.thread_id))["state"] == ""


if __name__ == "__main__":
    asyncio.run(main())
