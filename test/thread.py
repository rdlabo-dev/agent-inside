import asyncio
import json
from types import SimpleNamespace
from unittest import TestCase

from agent_inside import Agent, AgentError, key_value_storage, memory_storage
from agent_inside.providers import chat


async def create(*, model, messages):
    prior = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(prior) if prior else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


async def check_lock(storage):
    order = []

    async def enter(name):
        async with storage.with_lock("one"):
            order.append(name)

    with TestCase().assertRaisesRegex(ValueError, "failed"):
        async with storage.with_lock("one"):
            waiting = asyncio.create_task(enter("cancelled"))
            next_turn = asyncio.create_task(enter("next"))
            await asyncio.sleep(0)
            waiting.cancel()
            with TestCase().assertRaises(asyncio.CancelledError):
                await waiting
            async with storage.with_lock("two"):
                order.append("other")
            raise ValueError("failed")
    await next_turn
    assert order == ["other", "next"]


async def check_prefix(agent, prefix):
    keys = []

    class Store:
        def with_lock(self, key):
            keys.append(key)
            return asyncio.Lock()

        async def load(self, key):
            keys.append(key)

        async def save(self, key, value):
            keys.append(key)
            self.snapshot = value

    store = Store()
    store.prefix = prefix
    saved = await agent.run("Table", storage=store)
    key = f"{prefix}:{saved.thread_id}" if prefix else saved.thread_id
    assert keys == [key, key, key]
    assert json.loads(store.snapshot)["id"] == saved.thread_id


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
    assert len(prompts) == 42
    assert len(prompts[-1]) == 2
    assert "private screen" not in str(prompts[-1])
    assert json.loads(prompts[-1][-1]["content"])["dialogue"][0] == ["Topic 0".ljust(335, "."), "OK"]
    saved = await agent.restore(thread_id, storage=storage)
    assert len(prompts) == 42 and len(saved.history) == 80
    assert saved.history[0]["content"] == "Topic 1".ljust(335, ".") and "Terrace" not in str(saved.history)
    await agent.run("Change dinner to three", thread_id=thread_id, storage=storage)
    assert len(prompts) == 43 and json.loads(prompts[-1][2]["content"]) == notes
    assert prompts[-1][-1]["content"] == "Change dinner to three"

    # Cancellation during model I/O releases the lock with the answer intact.
    started = asyncio.Event()

    async def wait_for_cancel(*, model, messages):
        if messages[-1]["content"].startswith("{"):
            started.set()
            await asyncio.Event().wait()
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Saved", tool_calls=[]))])

    interrupted = Agent(chat(wait_for_cancel, model="offline"))
    first = await interrupted.run("a" * 9000, storage=storage)
    task = asyncio.create_task(interrupted.run("b" * 9000, thread_id=first.thread_id, storage=storage))
    await asyncio.wait_for(started.wait(), timeout=3)
    task.cancel()
    with TestCase().assertRaises(asyncio.CancelledError):
        await task
    recovered = await asyncio.wait_for(interrupted.restore(first.thread_id, storage=storage), timeout=3)
    assert recovered.history[0]["content"] == "b" * 9000
    assert recovered.output == "Saved"

    # A host callback failure must not be mistaken for a model failure.
    first = await agent.run("a" * 9000, storage=storage)
    events = []

    def progress(event):
        events.append(event)
        if len(events) == 2:
            raise RuntimeError("Host stopped")

    with TestCase().assertRaisesRegex(RuntimeError, "Host stopped"):
        await agent.run("b" * 9000, thread_id=first.thread_id, storage=storage, on_progress=progress)
    saved = await agent.restore(first.thread_id, storage=storage)
    assert saved.history[0]["content"] == "b" * 9000
    assert saved.output == "OK"


async def check_key_value(agent):
    rows = {}
    locks = {}

    class Client:
        async def get(self, key):
            assert locks[key.decode()].locked()
            return rows.get(key)

        async def set(self, key, data):
            assert locks[key.decode()].locked()
            rows[key] = data
            return True

    def storage():
        return key_value_storage(client, with_lock=lambda key: locks.setdefault(key, asyncio.Lock()), prefix="guest")

    client = Client()
    first = await agent.run("予約", storage=storage())
    assert set(rows) == {f"guest:{first.thread_id}".encode()}
    assert (await agent.restore(first.thread_id, storage=storage())).history[0]["content"] == "予約"
    rows.clear()
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.restore(first.thread_id, storage=storage())
    assert conflict.exception.reason == "thread_conflict"

    async def reject(key, data):
        return False

    client.set = reject
    with TestCase().assertRaisesRegex(RuntimeError, "save"):
        await agent.run("Table", storage=storage())


async def main():
    await check_compression()
    agent = Agent(chat(create, model="offline"))
    await check_key_value(agent)
    await check_prefix(agent, "restaurant")
    await check_prefix(agent, "")
    a, b = memory_storage(), memory_storage()
    await asyncio.wait_for(check_lock(a), timeout=3)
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
    seeded = await agent.run("Table", storage=a, prior=[("Earlier", "Private")])
    assert seeded.output == "Earlier/Private"
    follow_up = await agent.run("Four", thread_id=seeded.thread_id, storage=a)
    assert follow_up.output == "Table/Earlier/Private"
    saved = await agent.restore(seeded.thread_id, storage=a)
    assert [message["content"] for message in saved.history] == ["Table", "Earlier/Private", "Four", follow_up.output]
    assert isinstance(await a.load("agent-inside:" + first.thread_id), str)
    await a.save("agent-inside:" + seeded.thread_id, "")
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", thread_id=seeded.thread_id, storage=a)
    assert await a.load("agent-inside:" + seeded.thread_id) == ""
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.run("Four", thread_id=first.thread_id, storage=b)
    assert conflict.exception.reason == "thread_conflict"
    assert "Restore" in str(conflict.exception)
    assert (await agent.run("Four", thread_id=first.thread_id, storage=a)).output == "Table/How many guests?"
    assert (await agent.run("Four", thread_id=other.thread_id, storage=b)).output == "Birthday/How many guests?"


if __name__ == "__main__":
    asyncio.run(main())
