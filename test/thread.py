import asyncio
from types import SimpleNamespace
from unittest import TestCase

from agent_inside import Agent, AgentError, memory_storage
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


async def main():
    agent = Agent(chat(create, model="offline"))
    a, b = memory_storage(), memory_storage()
    await asyncio.wait_for(check_lock(a), timeout=3)
    reply = await agent.run("Private question")
    assert reply.status == "completed" and reply.output == "How many guests?" and reply.thread_id is None
    assert not {"text", "action_status", "finish_reason", "total_tokens", "limit_reason"}.intersection(vars(reply))
    first, other = await asyncio.gather(agent.run("Table", storage=a), agent.run("Birthday", storage=b))
    seeded = await agent.run("Table", storage=a, prior=[("Earlier", "Private")])
    assert seeded.output == "Earlier/Private"
    follow_up = await agent.run("Four", thread_id=seeded.thread_id, storage=a)
    assert follow_up.output == "Table/Earlier/Private"
    assert isinstance(await a.load(first.thread_id), str)
    await a.save(seeded.thread_id, "")
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", thread_id=seeded.thread_id, storage=a)
    assert await a.load(seeded.thread_id) == ""
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.run("Four", thread_id=first.thread_id, storage=b)
    assert conflict.exception.reason == "thread_conflict"
    assert "Restore" in str(conflict.exception)
    assert (await agent.run("Four", thread_id=first.thread_id, storage=a)).output == "Table/How many guests?"
    assert (await agent.run("Four", thread_id=other.thread_id, storage=b)).output == "Birthday/How many guests?"


if __name__ == "__main__":
    asyncio.run(main())
