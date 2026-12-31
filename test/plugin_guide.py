"""Run both guide snippets together with the installed SDK."""

import asyncio
import json

from agent_inside import Agent, memory_storage
from plugin import context, get_booking, pairs, reading


class Model:
    def generate(self, text, *, history, **options):
        if not history:
            return {"calls": [dict(name="get_booking", args={"booking_id": "B42"})]}
        self.received = history[-1]["result"]
        return {"text": "done"}


async def main():
    for question in [reading.question, "What is the total for booking B42?"]:
        model = Model()
        storage = memory_storage()
        agent = Agent(model, tools=[get_booking], plugins=[pairs])
        result = await agent.run(question, context=context, storage=storage)
        assert result.usage.requests == 2
        record = (await storage.load(result.thread_id))["messages"][-1]["tools"][0]["output"]
        assert record == {"guests": 2, "total": 100}
        if question == reading.question:
            row, note = model.received.split("\n")
            assert json.loads(row) == record
            assert json.loads(note)["calculation"]["fact"] == "all paired"
        else:
            assert model.received == record


asyncio.run(main())
