import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace

from agent_inside import Agent
from agent_inside.providers import chat


async def create(*, model, messages):
    prior = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(prior) if prior else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


async def main():
    model = chat(create, model="offline")
    thread = Agent(model).thread()
    first, second = await asyncio.gather(thread.run("Table"), thread.run("Four"))
    assert first.thread_id == thread.id and second.text == "Table/How many guests?"

    rows = {}

    @asynccontextmanager
    async def storage(key):
        async def load():
            return rows.get(key)

        async def save(data):
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    stored = Agent(model, storage=storage)
    assert (await stored.run("Private question")).thread_id is None and not rows
    started = await stored.thread().run("Table")
    assert started.thread_id in rows
    assert (await stored.thread(id=started.thread_id).run("Four")).text == "Table/How many guests?"


asyncio.run(main())
