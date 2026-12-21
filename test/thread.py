import asyncio
from types import SimpleNamespace

from agent_inside import Agent
from agent_inside.providers import chat


async def create(*, model, messages):
    prior = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(prior) if prior else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


async def main():
    thread = Agent(chat(create, model="offline")).thread()
    first, second = await asyncio.gather(thread.run("Table"), thread.run("Four"))
    assert first.thread_id == thread.id and second.text == "Table/How many guests?"


asyncio.run(main())
