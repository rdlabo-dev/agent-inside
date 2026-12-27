import asyncio
import json
import logging
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace as Item
from typing import Annotated, TypedDict
from unittest import TestCase
from unittest.mock import patch

from agent_inside import Agent, AgentError, memory_storage, tool
from agent_inside.providers import chat
from pydantic import Field
from tools import booking, calls, tables
from turn import capture


class Amount(TypedDict):
    amount: Annotated[int, Field(description="Expense amount")]


@tool()
def claimed(claimId: Annotated[str, Field(description="Submitted claim number")]) -> Amount:
    """Read claim totals"""
    calls.append(f"claimed:{claimId}")
    return {"amount": 2508}


@tool()
def transferred(claimId: Annotated[str, Field(description="Paid claim number")]) -> Amount:
    """Read transfers"""
    calls.append(f"transferred:{claimId}")
    return {"amount": 2608}


@tool()
def posted(period: Annotated[str, Field(description="Posting month")]) -> Amount:
    """Read postings"""
    calls.append(f"posted:{period}")
    return {"amount": 2710}


@tool()
def paid(period: Annotated[str, Field(description="Transfer month")]) -> Amount:
    """Read payments"""
    calls.append(f"paid:{period}")
    return {"amount": 2810}


expenses = {"claimed": claimed, "transferred": transferred, "posted": posted, "paid": paid}


class Party(TypedDict):
    guests: int


@tool()
def party() -> list[Party]:
    """Read my party size"""
    calls.append("party")
    return [{"guests": 4}]


@tool()
def warehouse() -> int:
    """Warehouse stock only"""
    raise AssertionError("Wrong source")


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
    prior_schemas = cursor_schemas
    context = Item(allowed=case.get("allowed", True))

    def create(*, model, messages, tools=None):
        nonlocal generates, prior_schemas
        conversions = cursor_schemas - prior_schemas
        prior_schemas = cursor_schemas
        step = case["steps"].pop(0)
        if "tiers" in case:
            assert model == case["tiers"].pop(0)
        is_review = not tools and '"proposal"' in messages[1]["content"]
        is_generate = not isinstance(step, dict) and not is_review
        if is_generate:
            generates += 1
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
            step = case["text"]
        elif is_generate and generates == case.get("maxSteps", 5) + 1:
            assert not tools
        elif tools and "expenses" in case:
            assert [t["function"]["name"] for t in tools] == list(case["expenses"])
        elif tools:
            assert any(t["function"]["name"] == "booking" for t in tools) == context.allowed
            definition = next(t["function"] for t in tools if t["function"]["name"] == "tables")
            assert "totalJPY" in definition["description"]
            assert "guests" in definition["parameters"]["properties"]
        else:
            assert [m["role"] for m in messages] == ["system", "user"]
            review = json.loads(messages[-1]["content"])
            assert review["question"] == request_text
            assert len(review["history"]) == len(calls)
            name = review["proposal"]["name"]
            if "expenses" in case:
                source, field, label, _ = case["expenses"][name]
                assert "Expense amount" not in review["description"]
                base, reads = review["description"].split("\nReads [name,input,output]: ")
                assert base == source + "\nParameters: " + json.dumps({field: label}, separators=(",", ":"))
                assert json.loads(reads) == [[key, [field], ["amount"]] for key in case["expenses"]]
            if name == "party":
                assert '[["guests"]]' in review["description"]
                assert "tables" in review["description"] and "totalJPY" in review["description"]
                assert "Warehouse stock only" in review["description"]
                assert "booking" not in review["description"]
            if name == "page":
                # A dynamic input schema is read once for this review and kept fresh across requests.
                assert conversions == 1
                assert f"Opaque page token {cursor_schemas}" in review["description"]
            if step == "revoke":
                context.allowed = False
                step = "accept"
        if step in ("$next", "$items"):
            pages = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
            step = (
                ["page", {"cursor": pages[-1]["nextCursor"]}]
                if step == "$next"
                else ",".join(str(i) for p in pages for i in p["items"])
            )
        if step == "$party":
            step = ["tables", {"guests": json.loads(messages[-1]["content"])[0]["guests"]}]
        if step == "$result":
            result = json.loads(messages[-1]["content"])
            step = str(result.get("totalJPY", result.get("amount")) if isinstance(result, dict) else result[0])
        if step == "$truncatedAccept":
            return Item(choices=[Item(message=Item(content="accept", tool_calls=[]), finish_reason="length")])
        if step == "$invalidJson":
            reply = Item(tool_calls=[Item(function=Item(name="tables", arguments="{"))])
        elif isinstance(step, list):
            reply = Item(tool_calls=[Item(function=Item(name=step[0], arguments=json.dumps(step[1])))])
        else:
            reply = Item(content=step, tool_calls=[])
        return Item(choices=[Item(message=reply)], usage=Item(prompt_tokens=1, completion_tokens=1, total_tokens=2))

    events = []
    logs = []

    class Capture(logging.Handler):
        def emit(self, record):
            logs.append(record.agent_inside)
            raise RuntimeError("logger unavailable")

    logger = logging.Logger("test", logging.DEBUG)
    logger.addHandler(Capture())
    model = chat(create, model="offline")
    if "tiers" in case:
        model = {tier: chat(create, model=tier) for tier in ("routine", "reasoning", "advanced")}
    tools = (
        [expenses[key] for key in case["expenses"]] if "expenses" in case else [tables, booking, page, party, warehouse]
    )
    limits = {"max_steps": case["maxSteps"]} if "maxSteps" in case else None
    agent = Agent(
        model, reviewer=case.get("reviewer"), limits=limits, time_zone=case.get("timeZone"), logger=logger, tools=tools
    )
    try:
        streamed = agent.stream(
            case["question"],
            context=context,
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
        assert "stop" not in case and result.status == "completed" and result.output == case.get("text"), result
    if case.get("stop") != "denied":
        assert logs[-1].get("limitReason") == case.get("limitReason")
        if case.get("limitReason"):
            assert logs[-1]["totalTokens"] == case.get("totalTokens", 0)
    if "logs" in case:
        assert [e["event"] for e in logs] == case["logs"]
        assert [e["verdict"] for e in logs if "verdict" in e] == ["arguments", "accept"]
        assert logs[4]["tool"] == "tables"
        assert all(e["durationMs"] >= 0 for e in logs)
        assert not any(secret in str(logs) for secret in ("guests", "20000", "private", "four"))
    if "events" in case:
        assert events == case["events"]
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


async def generation_limits():
    async def generate(question, *, tools, **kwargs):
        await asyncio.sleep(0)
        if tools:
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}, 1
        return {"text": "19:00 is open"}, 1

    model = Item(generate=generate, review=lambda *args, **kwargs: ("accept", 1))
    for max_steps in (0, -1, 256, 1.5, 2.0, True, False, "2", None):
        with TestCase().assertRaisesRegex(ValueError, "max_steps"):
            Agent(model, limits={"max_steps": max_steps})
    for invalid in (1, [], {"maxSteps": 1}):
        with TestCase().assertRaises(TypeError):
            Agent(model, limits=invalid)
    Agent(model, limits={"max_steps": 255})

    limits = {"max_steps": 1}
    agent = Agent(model, tools=[tables], limits=limits)
    limits["max_steps"] = 2
    storage = memory_storage()
    first, parallel = await asyncio.gather(agent.run("First", storage=storage), agent.stream("Parallel").result)
    following = await agent.run("Next", storage=storage, thread_id=first.thread_id)
    assert [reply.usage.requests for reply in (first, parallel, following)] == [3, 3, 3]
    calls.clear()
    with TestCase().assertRaises(AgentError) as stopped:
        await agent.run("Budget", token_budget=2)
    assert stopped.exception.reason == "limit" and stopped.exception.limit_reason == "token_budget"
    assert calls == [4]


asyncio.run(generation_limits())


async def oversized_requests():
    @tool()
    def lookup(query: str) -> str:
        events.append("read")
        return "x" * size

    lookup.__doc__ = "a" * 53000
    for query, size, expected, reason in [
        ("b" * 13200, 0, ["generate"], "request_size"),
        ("🍷" * 3000, 0, ["generate"], "request_size"),
        ("q", 13200, ["generate", "review", "read"], "request_size"),
        ("q", 20000, ["generate", "review", "read"], None),
    ]:
        events = []

        def create(**request):
            assert len(json.dumps(request).encode()) <= 65536
            if "tools" not in request:
                events.append("review")
                return Item(choices=[Item(message=Item(content="accept", tool_calls=[]))])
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
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}, 5

        def review(self, *args, **kwargs):
            return "intent", -4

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
