"""Check the installed wheel from an application using strict typing."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, assert_type

from agent_inside import Agent, Interrupt, Result, tool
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


def approve(*, thread_id: str, action_id: str, interrupt: Interrupt, context: object) -> bool:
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
    assert_type((await agent.thread().run("Count", output=Answer)).output, Answer | None)
    plain = await agent.run("Hello")
    assert_type(plain.text, str | None)
    await agent.run("Hello", token_budget="1")  # type: ignore[arg-type]
    await agent.thread().run("Hello", prior=[])  # type: ignore[call-arg]
    reads = Agent(model, tools=[lookup], storage=storage, version="1").thread()
    await reads.restore()  # type: ignore[attr-defined]
    await reads.resume(action_id="id", approved=True)  # type: ignore[attr-defined]
    await change(2, context="host", preview=True)  # type: ignore[arg-type]
    await change(2, context="host", hash="old")  # type: ignore[arg-type]
    forms = Agent(tools=[change], storage=storage, version="1")
    saved = forms.thread(id="thread")
    restored = await saved.restore()
    assert_type(restored, Result[None])
    assert_type(restored.summary, str | None)
    assert_type(restored.warnings, list[str] | None)
    assert_type(restored.expires_at, int | None)
    restored.interrupt  # type: ignore[attr-defined]
    restored.preview  # type: ignore[attr-defined]
    await saved.run("Hello")  # type: ignore[attr-defined]
    await saved.resume(action_id="id", approved="yes")  # type: ignore[arg-type]
    conversation = Agent(model, tools=[lookup, change], storage=storage, version="1").thread()
    assert_type(await conversation.resume(action_id="id", approved=False), Result[None])
    create_mcp_server("app", version="1", tools=[change], allowed_hosts=["localhost"], storage=storage, approve=approve)
