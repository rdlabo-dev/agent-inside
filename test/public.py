"""Check the installed wheel from an application using strict typing."""

from typing import Any, Literal, assert_type

from agent_inside import (
    Agent,
    AgentError,
    AgentHooks,
    AgentPlugin,
    BeforeGenerateInput,
    BeforeGenerateOutput,
    Compression,
    CompressionGoal,
    Message,
    PluginRead,
    PluginTool,
    ProgressStage,
    Restored,
    Result,
    StreamEvent,
    StreamResult,
    Thread,
    ThreadStorage,
    Usage,
    memory_storage,
    tool,
)
from agent_inside.mcp import create_mcp_server
from agent_inside.providers import chat
from mcp import types
from pydantic import BaseModel


def closed_cases(result: Result[str], event: StreamEvent, stage: ProgressStage, error: AgentError) -> None:
    assert_type(
        result.status, Literal["completed", "pending", "executed", "rejected", "not_executed", "outcome_unknown"]
    )
    assert_type(event["type"], Literal["progress", "text", "reset"])
    assert_type(stage, Literal["compress", "generate", "tool", "read", "preview"])
    assert_type(error.reason, Literal["error", "limit", "max_steps", "thread_conflict"])
    assert_type(error.limit_reason, Literal["request_size", "token_budget"] | None)


def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
    assert_type(ctx.question, str)
    assert_type(ctx.step, int)
    assert_type(ctx.answer_only, bool)
    tools = assert_type(ctx.tools, tuple[PluginTool, ...])
    reads = assert_type(ctx.get_reads(), tuple[PluginRead, ...])
    if not reads:
        return {"active_tools": [tool.name for tool in tools]}
    return {"context": ctx.question, "notes": [{"read_index": 0, "text": reads[0].tool.name}]}


async def asynchronous(ctx: BeforeGenerateInput) -> BeforeGenerateOutput:
    return {"context": ctx.question}


class Answer(BaseModel):
    count: int


@tool()
def lookup(count: int, *, context: str) -> int:
    """Look up the count."""
    return count


storage = assert_type(memory_storage(), ThreadStorage)


class LocalStorage:
    async def load(self, key: str) -> Thread | None:
        return None

    async def save(self, key: str, thread: Thread, added: list[Message]) -> bool:
        return False


local: ThreadStorage = LocalStorage()
current_thread: Thread = {
    "state": "{}",
    "messages": [],
    "compression": Compression(
        message_id=2, version=1, summary="Earlier", goals=[CompressionGoal(goal="Dinner", constraints=["Four guests"])]
    ),
    "version": 0,
}
assert_type(current_thread["compression"]["summary"], str)
for entry in current_thread["compression"]["goals"]:
    assert_type(entry["goal"], str)
    assert_type(entry["constraints"], list[str])
for message in current_thread["messages"]:
    for saved in message.get("tools", []):
        assert_type(saved["name"], str)
        assert_type(saved.get("tool_id"), str | None)
        assert_type(saved["input"], dict[str, Any])
        assert_type(saved["output"], Any)


def approve(*, offer: Result[None], context: object) -> bool:
    return False


@tool(id="booking.change", preview=lambda **kw: {})
def change(count: int, *, context: str, revision: str, action_id: str) -> int:
    """Change the count."""
    return count


@tool(id="count.set", preview=lambda **kw: {})
def set_count(count: int) -> int:
    return count


@tool(id="count.save", preview=lambda **kw: {})
async def save_count(count: int) -> Answer:
    return Answer(count=count)


async def check(show: bool) -> None:
    assert_type(lookup(2, context="host"), int)
    assert_type(lookup(2, context="host", storage=storage), int)
    lookup(2)  # type: ignore[call-overload]
    lookup("2", context="host")  # type: ignore[call-overload]
    model = chat(lookup, model="offline")
    select = AgentPlugin(id="lookup", hooks=AgentHooks(before_generate=before_generate))
    Agent(model, plugins=[select])
    AgentHooks(before_generate=asynchronous)  # type: ignore[arg-type]
    _, generated = await model.generate("Hello", tools={}, system="", history=[])
    assert_type(generated, int | None)
    Agent({"routine": model, "reasoning": model, "advanced": model}, router=model)
    agent = Agent(model, tools=[lookup], time_zone="UTC", limits={"max_steps": 10})
    answer = await agent.run(
        "Count", output=Answer, files=[{"media_type": "application/pdf", "data": b"x", "filename": "menu.pdf"}]
    )
    assert_type(answer, Result[Answer])
    if answer.status == "completed":
        assert_type(answer.output, Answer)
    assert_type((await agent.run("Count", storage=storage, output=Answer)).output, Answer | str | None)
    await agent.run("Again", thread_id=answer.thread_id, storage=storage)
    await agent.run("Count", new_thread_id="00000000-0000-4000-8000-000000000001", storage=storage)
    agent.stream("Count", new_thread_id="00000000-0000-4000-8000-000000000002", storage=storage)
    await agent.run("Again", history=[("Hello", "Hi")])  # type: ignore[call-arg]
    await agent.run({"threadId": "id", "question": "Again"}, storage=storage)  # type: ignore[arg-type]
    plain = await agent.run("Hello", time_zone="Asia/Tokyo")
    assert_type(plain.usage, Usage)
    assert_type(plain.usage.requests, int)
    assert_type(plain.usage.total_tokens, int | None)
    assert_type(plain.output, str | None)
    if plain.status == "completed":
        assert_type(plain.output, str)
    streamed = agent.stream("Hello", storage=storage)
    assert_type(streamed, StreamResult[str])
    async for ev in streamed.stream:
        assert_type(ev, StreamEvent)
        if ev["type"] == "progress":
            assert_type(ev["stage"], ProgressStage)
            assert_type(ev.get("description"), str | None)
        elif ev["type"] == "text":
            assert_type(ev["text"], str)
    _events: list[StreamEvent] = [
        {"type": "progress", "stage": "generate"},
        {"type": "progress", "stage": "tool", "description": "Check availability"},
        {"type": "text", "text": "Open"},
        {"type": "reset"},
    ]
    await streamed.close()
    assert_type(await streamed.result, Result[str])
    await agent.run("Hello", on_progress=lambda _: None)  # type: ignore[call-arg]
    agent.stream("Hello", on_progress=lambda _: None)  # type: ignore[call-arg]
    assert_type(agent.stream("Count", output=Answer), StreamResult[Answer])
    agent.stream("Hello", action_id="id", action="approve")  # type: ignore[call-arg]
    await agent.run("Hello", token_budget="1")  # type: ignore[arg-type]
    Agent(model, limits={"max_steps": "1"})  # type: ignore[arg-type]
    await agent.run("Hello", limits={"max_steps": 2})  # type: ignore[call-arg]
    Agent(model, storage=storage)  # type: ignore[call-arg]
    Agent(tools=[change], version="1")  # type: ignore[call-arg]
    forms = Agent(model, tools=[change], version="1")
    await change(1, context="host")  # type: ignore[call-overload]
    await change(1, storage="invalid")  # type: ignore[call-overload]
    await change(action="oops", action_id="id", storage=storage)  # type: ignore[call-overload]
    await change(action="approve", storage=storage)  # type: ignore[call-overload]
    await change(action_id="id", storage=storage)  # type: ignore[call-overload]
    assert_type(await change(action="reject", action_id="id", context="host", storage=storage), Result[None])
    await set_count(1, preview=True)  # type: ignore[call-overload]
    await set_count(1, preview="no", storage=storage)  # type: ignore[call-overload]
    await set_count(1, preview=False, action_id="id")  # type: ignore[call-overload]
    await set_count(1, preview=False, version="1")  # type: ignore[call-overload]
    await set_count(1, storage=storage, revision="injected")  # type: ignore[call-overload]
    await set_count(1, storage=storage, approval_timeout_ms="1000")  # type: ignore[call-overload]
    await set_count(1, action_id="id", action="approve", storage=storage)  # type: ignore[call-overload]
    assert_type(await set_count(1, preview=False), int)
    assert_type(await save_count(count=2, preview=False), Answer)
    assert_type(await set_count(1, storage=storage, preview=True), Result[None])
    assert_type(await set_count(1, storage=storage, preview=show), Result[None] | int)
    offer = await change(1, context="host", storage=storage)
    if offer.status == "pending":
        assert_type(offer.action_id, str)
        assert_type(offer.changes, dict[str, Any])
    restored = await forms.restore("thread", storage=storage)
    assert_type(restored, Restored)
    if restored.status == "completed":
        assert_type(restored.output, str)
    typed = await forms.restore("thread", storage=storage, output=Answer)
    if typed.status == "completed":
        assert_type(typed.output, Answer)
    elif typed.status == "executed":
        assert_type(typed.output, str)
    assert_type(restored.history[0]["role"], Literal["user", "assistant"])
    assert_type(restored.history[0]["content"], str)
    if restored.status == "outcome_unknown":
        assert_type(restored.action_id, str)
    if restored.status == "pending":
        assert_type(restored.action_id, str)
        assert_type(restored.summary, str)
        assert_type(restored.warnings, list[str] | None)
        assert_type(restored.expires_at, int)
        await forms.run(action_id=restored.action_id, action="approve", storage=storage)
    assert_type(await forms.run(action_id="id", action="reject", storage=storage), Result[str])
    create_mcp_server(
        "app",
        version="1",
        title="Venue",
        tool_options={"change": {"title": "Booking", "annotations": {"openWorldHint": False}}},
        description="Check availability",
        icons=[types.Icon(src="https://example.org/icon.png")],
        website_url="https://example.org",
        tools=[change],
        allowed_hosts=["localhost"],
        storage=lambda _: storage,
        approve=approve,
    )
