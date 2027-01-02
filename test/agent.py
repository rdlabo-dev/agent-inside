import asyncio
import json
import logging
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace as Item
from typing import Annotated, Literal, TypedDict
from unittest import TestCase
from unittest.mock import patch

from agent_inside import (
    Agent,
    AgentError,
    AgentHooks,
    AgentPlugin,
    AsyncAgentHooks,
    AsyncAgentPlugin,
    memory_storage,
    tool,
)
from agent_inside.providers import chat
from pydantic import AfterValidator, BaseModel, BeforeValidator, Field
from tools import booking, calls, tables
from turn import capture


class Summary(BaseModel):
    guests: int
    date: date


class GuestText(Summary):
    guests: Annotated[
        int, BeforeValidator(lambda v: json.loads(v) if isinstance(v, str) else v, json_schema_input_type=str)
    ]


class Group(BaseModel):
    area: Literal["window", "bar"]
    size: Annotated[int, Field(le=8)]


@tool()
def seating(groups: list[Group]) -> bool:
    """Check seating for groups"""
    raise AssertionError("Invalid input executed")


@tool()
def deposit(amount: Decimal) -> str:
    """Check a deposit."""
    calls.append(str(amount))
    return str(amount)


class Party(TypedDict):
    guests: int


@tool()
def party(booking: Party | None = None) -> list[Party]:
    """Read my party size"""
    calls.append("party")
    return [{"guests": 4}]


class Page(TypedDict):
    items: list[int]
    nextCursor: str | None


cursor_schemas = 0


def describe_cursor(schema):
    global cursor_schemas
    cursor_schemas += 1
    schema["description"] = f"Opaque page token {cursor_schemas}"


@tool()
def page(cursor: Annotated[str, Field(json_schema_extra=describe_cursor)]) -> Page:
    """List items starting at the supplied cursor"""
    calls.append(cursor)
    n = int(cursor[1:])
    return {"items": [n], "nextCursor": f"p{n + 1}" if n < 6 else None}


async def check(case, clock=None):
    request_text = case["question"]
    if "localTime" in case:
        request_text = f"Turn start: {case['localTime']}\nUser request: {request_text}"
    calls.clear()
    generates = 0
    context = Item(allowed=case.get("allowed", True))

    def create(*, model, messages, tools=None, response_format=None):
        nonlocal generates
        step = case["steps"].pop(0)
        if "excluded" in case:
            assert case["excluded"] not in messages[0]["content"]
        if "feedback" in case:
            assert (case["feedback"] in messages[0]["content"]) == (generates == 1)
        if "tiers" in case:
            assert model == case["tiers"].pop(0)
        assert messages[1]["content"] == request_text
        if clock:
            clock.return_value += 86400000000000
            assert "Use screen data" not in messages[0]["content"]
        assert "privateNote" not in json.dumps(messages)
        if isinstance(step, dict):
            assert len(messages) == 2 and not tools
            step = json.dumps(step)
        elif step == "$answerOnly":
            assert not tools
            if "answerHint" in case:
                assert case["answerHint"] in messages[0]["content"]
                assert "Wrong type: guests" in messages[0]["content"]
                assert json.loads(messages[-1]["content"])["totalJPY"] == 20000
            step = case.get("modelAnswer", case["text"])
        else:
            generates += 1
            if generates == case.get("maxSteps", 5) + 1:
                assert not tools
            else:
                assert any(t["function"]["name"] == "booking" for t in tools) == context.allowed
                if "hideFirst" in case:
                    assert any(t["function"]["name"] == case["hideFirst"] for t in tools) == (generates > 1)
                definition = next(t["function"] for t in tools if t["function"]["name"] == "tables")
                assert "totalJPY" in definition["description"]
                assert "guests" in definition["parameters"]["properties"]
                cursor = next(t["function"] for t in tools if t["function"]["name"] == "page")
                assert (
                    cursor["parameters"]["properties"]["cursor"]["description"] == f"Opaque page token {cursor_schemas}"
                )
        if step == "$revokeBooking":
            context.allowed = False
            step = ["booking", {}]
        if step in ("$next", "$items", "$results"):
            pages = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
            if step == "$next":
                step = ["page", {"cursor": pages[-1]["nextCursor"]}]
            elif step == "$items":
                step = ",".join(str(i) for p in pages for i in p["items"])
            else:
                step = ",".join(str(p["totalJPY"]) for p in pages)
        if step == "$party":
            step = ["tables", {"guests": json.loads(messages[-1]["content"])[0]["guests"]}]
        if step == "$result":
            result = json.loads(messages[-1]["content"])
            step = str(result["totalJPY"] if isinstance(result, dict) else result[0])
        if isinstance(step, list):
            proposed = step if isinstance(step[0], list) else [step]
            reply = Item(
                tool_calls=[
                    Item(function=Item(name=name, arguments=args if isinstance(args, str) else json.dumps(args)))
                    for name, args in proposed
                ]
            )
        else:
            reply = Item(content=step, tool_calls=[])
        return Item(choices=[Item(message=reply)], usage=Item(prompt_tokens=1, completion_tokens=1, total_tokens=2))

    events = []
    logs = []
    access_during_log = []

    class Capture(logging.Handler):
        def emit(self, record):
            logs.append(record.agent_inside)
            if record.agent_inside.get("reviewFailures"):
                try:
                    saved_read()
                except RuntimeError:
                    access_during_log.append("expired")
            raise RuntimeError("logger unavailable")

    logger = logging.Logger("test", logging.DEBUG)
    logger.addHandler(Capture())
    model = chat(create, model="offline")
    router = None
    if "tiers" in case:
        model = {tier: chat(create, model=tier) for tier in ("routine", "reasoning", "advanced")}
        if case["tiers"][0] == "router":
            router = chat(create, model="router")
    limits = {"max_steps": case["maxSteps"]} if "maxSteps" in case else None
    hooks = []

    def before_generate(ctx):
        hooks.append(ctx.step)
        if not ctx.step:
            return {"active_tools": [t.name for t in ctx.tools if t.name != case["hideFirst"]]}

    plugins = (
        [AgentPlugin(id="limit-tools", hooks=AgentHooks(before_generate=before_generate))]
        if "hideFirst" in case
        else []
    )
    reviewed = []
    if "direct" in case:

        def price(ctx):
            if ctx.get_reads():
                return {"answer": case["direct"]}

        saved_read = None

        def review(ctx):
            nonlocal saved_read
            if ctx.text:
                saved_read = ctx.get_reads
                reviewed.append(ctx.text)
                if case.get("reviewFailure") == "throw":
                    raise RuntimeError("privateNote")
                if ctx.text != str(ctx.get_reads()[0].result["totalJPY"]):
                    return {"retry": {"feedback": "privateNote"}}

        def delayed(ctx):
            review(ctx)
            if ctx.text:
                return asyncio.Event().wait()

        plugins.append(AgentPlugin(id="price", hooks=AgentHooks(before_generate=price)))
        if case.get("reviewFailure") == "timeout":
            plugins.append(AsyncAgentPlugin(id="review", hooks=AsyncAgentHooks(after_generate=delayed), timeout_ms=10))
        else:
            plugins.append(AgentPlugin(id="review", hooks=AgentHooks(after_generate=review)))
    agent = Agent(
        model,
        plugins=plugins,
        router=router,
        limits=limits,
        time_zone=case.get("timeZone"),
        logger=logger,
        tools=[tables, booking, page, party, deposit, seating],
    )
    summary = GuestText if case.get("structured") == "guestText" else Summary
    try:
        streamed = agent.stream(
            case["question"],
            context=context,
            output=summary if case.get("structured") else None,
            token_budget=case.get("tokenBudget"),
            time_zone=case.get("overrideZone"),
            instructions="a" * case["instructionBytes"] if "instructionBytes" in case else None,
        )
        async for event in streamed.stream:
            if event["type"] == "progress":
                events.append(event["stage"])
        result = await streamed.result
    except PermissionError:
        assert case["stop"] == "denied"
    except AgentError as exc:
        assert exc.reason == case["stop"]
        assert exc.limit_reason == case.get("limitReason")
        assert (exc.limit_reason or exc.reason) in str(exc)
        assert logs[-1]["finishReason"] == case["stop"]
    else:
        expected = summary.model_validate_json(case["text"]) if case.get("structured") else case.get("text")
        assert "stop" not in case and result.status == "completed" and result.output == expected, result
    if case.get("stop") != "denied":
        assert logs[-1].get("limitReason") == case.get("limitReason")
        if case.get("limitReason"):
            assert logs[-1]["totalTokens"] == case.get("totalTokens", 0)
    if "logs" in case:
        assert [e["event"] for e in logs] == case["logs"]
        assert logs[-1]["totalTokens"] == 6
        assert logs[2]["tool"] == "tables"
        assert all(e["durationMs"] >= 0 for e in logs)
        assert not any(secret in str(logs) for secret in ("guests", "20000", "private", "four"))
    if "events" in case:
        assert events == case["events"]
    if "hideFirst" in case:
        assert hooks == [0, 1, 2]
    if "direct" in case:
        assert reviewed == case["reviewed"]
        assert logs[-1].get("reviewFailures") == (1 if "reviewFailure" in case else None)
        assert "privateNote" not in str(logs) and case["direct"] not in str(logs)
        assert access_during_log == (["expired"] if "reviewFailure" in case else [])
    assert calls == case["calls"] and not case["steps"] and not case.get("tiers")


cases = json.loads(Path(__file__).with_name("cases.json").read_text())
for case in cases:
    if "instant" in case:
        with patch(
            "time.time_ns", return_value=int(datetime.fromisoformat(case["instant"]).timestamp()) * 10**9
        ) as clock:
            asyncio.run(check(case, clock))
    else:
        asyncio.run(check(case))
print("Python", len(cases), "shared cases passed")


async def revoke_after_routing():
    context = Item(allowed=True)
    storage = memory_storage()
    requests = []

    def generate(question, *, history, **kwargs):
        requests.append(history)
        if len(requests) == 1:
            return {"calls": [{"name": "booking", "args": {}}]}
        return {"text": "Found it."}

    class Revoke(logging.Handler):
        def emit(self, record):
            if record.agent_inside["event"] == "routing":
                context.allowed = False

    logger, _ = capture()
    router = Item(generate=lambda *args, **kwargs: {"text": '{"tier":"routine","confidence":1}'})
    models = dict.fromkeys(("routine", "reasoning", "advanced"), Item(generate=generate))
    agent = Agent(models, tools=[booking], router=router, logger=logger)
    first = await agent.run("Find my booking", context=context, storage=storage)
    saved = await storage.load(first.thread_id)
    assert saved["messages"][1]["tools"][0]["output"] == ["19:00"]
    logger.addHandler(Revoke())
    with TestCase().assertRaises(PermissionError):
        await agent.run("What time?", context=context, storage=storage, thread_id=first.thread_id)
    assert len(requests) == 2
    assert await storage.load(first.thread_id) == saved


asyncio.run(revoke_after_routing())


async def generation_limits():
    async def generate(question, *, tools, **kwargs):
        await asyncio.sleep(0)
        if tools:
            guests = 3 if question == "Parallel" else 4
            return {"calls": [{"name": "tables", "args": {"guests": guests}}]}, 1
        return {"text": "19:00 is open"}, 1

    model = Item(generate=generate)
    for max_steps in (0, -1, 256, 1.5, 2.0, True, False, "2", None):
        with TestCase().assertRaisesRegex(ValueError, "max_steps"):
            Agent(model, limits={"max_steps": max_steps})
    for invalid in (1, [], {"maxSteps": 1}):
        with TestCase().assertRaises(TypeError):
            Agent(model, limits=invalid)
    Agent(model, limits={"max_steps": 255})

    limits = {"max_steps": 1}
    seen = {}

    def before_generate(ctx):
        seen.setdefault(ctx.question, []).append((ctx.step, [read.result["totalJPY"] for read in ctx.get_reads()]))

    inspect = AgentPlugin(id="inspect", hooks=AgentHooks(before_generate=before_generate))
    agent = Agent(model, tools=[tables], limits=limits, plugins=[inspect])
    limits["max_steps"] = 2
    storage = memory_storage()
    first, parallel = await asyncio.gather(agent.run("First", storage=storage), agent.stream("Parallel").result)
    following = await agent.run("Next", storage=storage, thread_id=first.thread_id)
    assert [reply.usage.requests for reply in (first, parallel, following)] == [2, 2, 2]
    for question, total in {"First": 20000, "Parallel": 15000, "Next": 20000}.items():
        assert seen[question] == [(0, []), (1, [total])]
    calls.clear()
    with TestCase().assertRaises(AgentError) as stopped:
        await agent.run("Budget", token_budget=1)
    assert stopped.exception.reason == "limit" and stopped.exception.limit_reason == "token_budget"
    assert calls == [4]


asyncio.run(generation_limits())


async def custom_model_cannot_rewrite_read_hints():
    @tool()
    def price() -> Annotated[int, Field(description="Price in cents")]:
        """Read the current price."""
        return 1250

    class Model:
        def generate(self, question, *, tools, system, history):
            if tools:
                tools["price"]["outputSchema"]["description"] = "Modified definition"
                return {"calls": [{"name": "price", "args": {}}]}
            assert "Modified definition" not in system and "Price in cents" in system
            assert history[-1]["result"] == 1250
            return {"text": "12.50"}

    agent = Agent(Model(), tools=[price], limits={"max_steps": 1})
    assert (await agent.run("How much?")).output == "12.50"


asyncio.run(custom_model_cannot_rewrite_read_hints())


async def optional_answer_schema():
    @tool()
    def lookup() -> Annotated[str, Field(description="unitLabel" * 6500)]:
        """Look up a record"""
        return "a" * 10000

    def create(*, model, messages, tools=None):
        if tools:
            assert "unitLabel" in tools[0]["function"]["description"]
            reply = Item(tool_calls=[Item(function=Item(name="lookup", arguments="{}"))])
        else:
            assert "unitLabel" not in messages[0]["content"]
            assert messages[-1]["content"] == "'" + "a" * 10000 + "'"
            reply = Item(content="Found", tool_calls=[])
        return Item(choices=[Item(message=reply)])

    attempts = []

    def before_generate(ctx):
        attempts.append((ctx.step, ctx.answer_only))

    inspect = AgentPlugin(id="inspect", hooks=AgentHooks(before_generate=before_generate))
    agent = Agent(chat(create, model="mock"), tools=[lookup], limits={"max_steps": 1}, plugins=[inspect])
    assert (await agent.run("Find it")).output == "Found"
    # Rebuilding without optional schemas does not count as another generation.
    assert attempts == [(0, False), (1, True)]


asyncio.run(optional_answer_schema())


async def oversized_requests():
    @tool()
    def lookup(query: str) -> str:
        events.append("read")
        return "x" * size

    lookup.__doc__ = "a" * 53000
    for query, size, expected, reason in [
        ("b" * 20000, 0, ["generate"], None),
        ("b" * 13200, 0, ["generate", "read"], "request_size"),
        ("🍷" * 3000, 0, ["generate", "read"], "request_size"),
        ("q", 13200, ["generate", "read"], "request_size"),
        ("q", 20000, ["generate", "read"], None),
    ]:
        events = []

        def create(**request):
            assert len(json.dumps(request).encode()) <= 65536
            events.append("generate")
            fn = Item(name="lookup", arguments=json.dumps({"query": query}))
            return Item(choices=[Item(message=Item(tool_calls=[Item(function=fn)]))])

        logger, turn = capture()
        with TestCase().assertRaises(RuntimeError):
            await Agent(chat(create, model="mock"), logger=logger, tools=[lookup]).run("find")
        assert turn["finishReason"] == "limit" and turn.get("limitReason") == reason
        assert events == expected, events


asyncio.run(oversized_requests())


async def invalid_usage():
    class Model:
        def generate(self, *args, history, **kwargs):
            if history:
                return {"calls": [{"name": "tables", "args": {}}]}, -4
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}, 5

    logger, turn = capture()
    with TestCase().assertRaises(RuntimeError):
        await Agent(Model(), logger=logger, tools=[tables]).run("Table for four?", token_budget=6)
    assert turn["finishReason"] == "limit" and turn.get("totalTokens") is None
    assert turn["limitReason"] == "token_budget"


asyncio.run(invalid_usage())


async def observation():
    events = []

    def fail(*args, **kwargs):
        raise RuntimeError("model failed")

    model = Item(generate=lambda *args, **kwargs: {"text": "ok"})
    agent = Agent(model)
    streamed = agent.stream("Hello")
    async for event in streamed.stream:
        if event["type"] == "progress":
            events.append(event["stage"])
    assert (await streamed.result).output == "ok"
    assert events == ["generate"]
    model.generate = fail
    failed = agent.stream("Hello")
    async for _ in failed.stream:
        pass
    try:
        await failed.result
    except RuntimeError as error:
        assert str(error) == "model failed"
    else:
        raise AssertionError("Error swallowed")


asyncio.run(observation())


async def batched_change():
    """A change batched with a lookup waits for the evidence, then still asks for approval."""
    for preview in (True, False):
        made = []

        def describe(guests: int, **kwargs):
            return {"revision": "1", "summary": f"Table for {guests}", "changes": {"guests": guests}}

        @tool(id="booking.create", preview=describe)
        def reserve(guests: int) -> str:
            """Reserve a table"""
            made.append(guests)
            return "Reserved"

        replies = [
            [{"name": "reserve", "args": {"guests": 9}}, {"name": "tables", "args": {"guests": 4}}],
            [{"name": "reserve", "args": {"guests": 4}}],
        ]
        calls.clear()
        agent = Agent(
            Item(generate=lambda *args, **kwargs: {"calls": replies.pop(0)}), tools=[tables, reserve], version="1"
        )
        result = await agent.run(
            "Reserve for four if possible",
            storage=memory_storage(),
            preview=preview,
        )
        assert result.status == ("pending" if preview else "executed"), result
        assert calls == [4] and made == ([] if preview else [4]) and not replies


asyncio.run(batched_change())


async def revoke_within_batch():
    """Access revoked by one lookup stops the rest of its batch."""
    context = Item(allowed=True)

    @tool()
    def revoke(*, context) -> str:
        """End access"""
        context.allowed = False
        return "Ended"

    @tool(enabled=lambda context: context.allowed)
    def secret() -> str:
        """Read private data"""
        raise AssertionError("Dispatched after revocation")

    def model(*args, **kwargs):
        return {"calls": [{"name": name, "args": {}} for name in ("revoke", "secret")]}

    with TestCase().assertRaisesRegex(PermissionError, "Access denied"):
        await Agent(Item(generate=model), tools=[revoke, secret]).run("Go", context=context)


asyncio.run(revoke_within_batch())


async def unoffered_in_batch():
    """A batch naming an unoffered tool is rejected before any argument validator runs."""
    validated = []

    @tool()
    def count(guests: Annotated[int, AfterValidator(lambda value: validated.append(value) or value)]) -> str:
        """Count guests"""
        raise AssertionError("Dispatched from a rejected batch")

    replies = [
        {"calls": [{"name": "count", "args": {"guests": 4}}, {"name": "unknown", "args": {}}]},
        {"text": "Done"},
    ]
    result = await Agent(Item(generate=lambda *args, **kwargs: replies.pop(0)), tools=[count]).run("Count")
    assert result.output == "Done" and not validated


asyncio.run(unoffered_in_batch())
