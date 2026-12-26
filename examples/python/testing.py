import asyncio
from typing import Any
from uuid import uuid4

from agent_inside import Agent, AgentError, memory_storage, tool


# Script only the model. An accepting reviewer cannot approve a write.
class Model:
    def generate(self, question: str, **kwargs: Any) -> tuple[dict[str, Any], int]:
        return {"calls": [{"name": "reserve", "args": {"guests": 4}}]}, 7

    def review(self, question: str, proposal: dict[str, Any], **kwargs: Any) -> tuple[str, int]:
        return "accept", 7


async def main() -> None:
    price = 20
    bookings: list[int] = []

    def preview(guests: int, *, context: bool) -> dict[str, Any]:
        return {"summary": "Reserve seats?", "revision": str(price), "changes": {"total": price * guests}}

    @tool(id="reserve", enabled=lambda context: context, preview=preview)
    def reserve(guests: int, *, revision: str, action_id: str) -> int:
        """Reserve seats."""
        assert revision == str(price) and action_id
        bookings.append(guests)
        return guests

    agent = Agent(Model(), tools=[reserve], version="1")
    storage = memory_storage()
    question = "Reserve four seats"
    try:
        await agent.run(question, context=True, storage=storage, token_budget=1)
    except AgentError as error:
        assert error.limit_reason == "token_budget"
    else:
        raise AssertionError("Expected a budget stop")
    new_thread_id = str(uuid4())
    first = await agent.run(question, context=True, storage=storage, new_thread_id=new_thread_id)
    assert first.status == "pending" and not bookings
    assert first.changes == {"total": 80}
    assert first.usage.total_tokens == 14
    saved = await agent.restore(new_thread_id, context=True, storage=storage)
    assert saved.status == "pending" and saved.action_id == first.action_id
    assert saved.usage.requests == 0

    try:
        await agent.run(action_id=saved.action_id, action="approve", context=False, storage=storage)
    except AgentError as error:
        assert error.reason == "thread_conflict"
    else:
        raise AssertionError("Expected access denial")
    assert not bookings
    price = 25
    revised = await agent.run(action_id=saved.action_id, action="approve", context=True, storage=storage)
    assert revised.status == "pending" and revised.action_id != first.action_id
    assert revised.changes == {"total": 100} and not bookings
    declined = await agent.run(action_id=revised.action_id, action="reject", context=True, storage=storage)
    assert declined.status == "rejected" and not bookings

    next_offer = await agent.run(question, context=True, storage=storage)
    assert next_offer.status == "pending" and not bookings
    for _ in range(2):
        result = await agent.run(action_id=next_offer.action_id, action="approve", context=True, storage=storage)
        assert result.status == "executed"
    assert bookings == [4]
    print("One booking for four")


asyncio.run(main())
