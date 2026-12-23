import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest import TestCase

from agent_inside import Agent, AgentError
from agent_inside.providers import chat


async def create(*, model, messages):
    prior = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(prior) if prior else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


def account(rows):
    @asynccontextmanager
    async def storage(key):
        async def load():
            return rows.get(key)

        async def save(data):
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    return storage


async def main():
    agent = Agent(chat(create, model="offline"))
    a, b = account({}), account({})
    reply = await agent.run("Private question")
    assert reply.status == "completed" and reply.output == "How many guests?" and reply.thread_id is None
    assert not {"text", "action_status", "finish_reason", "total_tokens", "limit_reason"}.intersection(vars(reply))
    first, other = await asyncio.gather(agent.run("Table", storage=a), agent.run("Birthday", storage=b))
    seeded = await agent.run("Table", storage=a, prior=[("Earlier", "Private")])
    assert seeded.output == "Earlier/Private"
    follow_up = await agent.run("Four", thread_id=seeded.thread_id, storage=a)
    assert follow_up.output == "Table/Earlier/Private"
    for invalid in (
        agent.run({"threadId": first.thread_id, "question": "Four"}, storage=a),
        agent.run("Four", thread_id=first.thread_id),
        agent.run("Four", thread_id=" ", storage=a),
        agent.run("Four", thread_id=42, storage=a),
    ):
        try:
            await invalid
        except (TypeError, ValueError):
            pass
        else:
            raise AssertionError("Accepted an invalid follow-up")
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.run("Four", thread_id=first.thread_id, storage=b)
    assert conflict.exception.reason == "thread_conflict"
    assert "Restore" in str(conflict.exception)
    assert (await agent.run("Four", thread_id=first.thread_id, storage=a)).output == "Table/How many guests?"
    assert (await agent.run("Four", thread_id=other.thread_id, storage=b)).output == "Birthday/How many guests?"


if __name__ == "__main__":
    asyncio.run(main())
