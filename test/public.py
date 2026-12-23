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
    return count


async def check() -> None:
    assert_type(lookup(2, context="host"), int)
    lookup(2)  # type: ignore[call-arg]
    lookup("2", context="host")  # type: ignore[arg-type]
    model = chat(lookup, model="offline")
    await model.generate("Hello", tools={}, system="", history=[])
    agent = Agent(model, tools=[lookup])
    answer = await agent.run("Count", output=Answer, files=[("application/pdf", b"x", "menu.pdf")])
    assert_type(answer, Result[Answer])
    assert_type((await agent.run("Count", storage=storage, output=Answer)).output, Answer | str | None)
    await agent.run("Again", thread_id=answer.thread_id, storage=storage)
    await agent.run({"threadId": "id", "question": "Again"}, storage=storage)  # type: ignore[arg-type]
    plain = await agent.run("Hello")
    assert_type(plain.output, str | None)
    await agent.run("Hello", token_budget="1")  # type: ignore[arg-type]
    Agent(model, storage=storage)  # type: ignore[call-arg]
    Agent(tools=[change], version="1")  # type: ignore[call-arg]
    forms = Agent(model, tools=[change], version="1")
    restored = await forms.restore("thread", storage=storage)
    assert_type(restored, Result[None] | None)
    assert restored is not None
    assert_type(restored.summary, str | None)
    assert_type(restored.warnings, list[str] | None)
    assert_type(restored.expires_at, int | None)
    restored.interrupt  # type: ignore[attr-defined]
    restored.preview  # type: ignore[attr-defined]
    assert_type(await forms.run(action_id="id", action="reject", storage=storage), Result[None])
    create_mcp_server(
        "app", version="1", tools=[change], allowed_hosts=["localhost"], storage=lambda _: storage, approve=approve
    )
