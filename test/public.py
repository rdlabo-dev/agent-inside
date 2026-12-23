"""Check the installed wheel from an application using strict typing."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, assert_type

from agent_inside import Agent, Result, tool
from agent_inside.mcp import create_mcp_server
from agent_inside.providers import chat
from pydantic import BaseModel


class Answer(BaseModel):
    count: int


@tool()
def lookup(count: int, *, context: str) -> int:
    """Look up the count."""
    return count


class Row:
    snapshot: dict[str, Any] | None = None

    async def load(self) -> dict[str, Any] | None:
        return self.snapshot

    async def save(self, snapshot: dict[str, Any]) -> None:
        self.snapshot = snapshot


@asynccontextmanager
async def storage(key: str) -> AsyncIterator[Row]:
    yield Row()


def approve(*, offer: Result[None], context: object) -> bool:
    return False


@tool(id="booking.change", preview=lambda **kw: {})
def change(count: int, *, context: str, revision: str, action_id: str) -> int:
    """Change the count."""
    return count


async def check() -> None:
    assert_type(lookup(2, context="host"), int)
    lookup(2)  # type: ignore[call-arg]
    lookup("2", context="host")  # type: ignore[arg-type]
    model = chat(lookup, model="offline")
    await model.generate("Hello", tools={}, system="", history=[])
    agent = Agent(model, tools=[lookup])
    answer = await agent.run(
        "Count", output=Answer, files=[{"media_type": "application/pdf", "data": b"x", "filename": "menu.pdf"}]
    )
    assert_type(answer, Result[Answer])
    if answer.status == "completed":
        assert_type(answer.output, Answer)
    assert_type((await agent.run("Count", storage=storage, output=Answer)).output, Answer | str | None)
    await agent.run("Again", thread_id=answer.thread_id, storage=storage)
    await agent.run({"threadId": "id", "question": "Again"}, storage=storage)  # type: ignore[arg-type]
    plain = await agent.run("Hello")
    assert_type(plain.output, str | None)
    if plain.status == "completed":
        assert_type(plain.output, str)
    await agent.run("Hello", token_budget="1")  # type: ignore[arg-type]
    Agent(model, storage=storage)  # type: ignore[call-arg]
    Agent(tools=[change], version="1")  # type: ignore[call-arg]
    forms = Agent(model, tools=[change], version="1")
    offer = await change(1, context="host", storage=storage)
    if offer.status == "pending":
        assert_type(offer.action_id, str)
        assert_type(offer.changes, dict[str, Any])
    restored = await forms.restore("thread", storage=storage)
    assert_type(restored, Result[None] | None)
    assert restored is not None
    if restored.status == "pending":
        assert_type(restored.action_id, str)
        assert_type(restored.summary, str)
        assert_type(restored.warnings, list[str] | None)
        assert_type(restored.expires_at, int)
        await forms.run(action_id=restored.action_id, action="approve", storage=storage)
    assert_type(await forms.run(action_id="id", action="reject", storage=storage), Result[str])
    create_mcp_server(
        "app", version="1", tools=[change], allowed_hosts=["localhost"], storage=lambda _: storage, approve=approve
    )
