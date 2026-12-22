import asyncio
import json
import logging
from pathlib import Path
from types import SimpleNamespace as Item
from typing import Annotated, TypedDict

from agent_inside import Agent, tool
from agent_inside.providers import chat
from pydantic import Field
from tools import booking, calls, tables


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


@tool()
def page(cursor: Annotated[str, Field(description="Opaque page token")]) -> Page:
    """List items starting at the supplied cursor"""
    calls.append(cursor)
    n = int(cursor[1:])
    return {"items": [n], "nextCursor": f"p{n + 1}" if n < 5 else None}


async def check(case):
    calls.clear()
    context = Item(allowed=case.get("allowed", True))

    def create(*, model, messages, tools=None):
        step = case["steps"].pop(0)
        if events[-1] == "generate":
            assert messages[1]["content"] == case["question"]
        assert "privateNote" not in json.dumps(messages)
        if step == "$answerOnly":
            assert not tools
            step = case["text"]
        elif events[-1] == "generate" and events.count("generate") == 5:
            assert not tools
        elif tools:
            assert any(t["function"]["name"] == "booking" for t in tools) == context.allowed
            definition = next(t["function"] for t in tools if t["function"]["name"] == "tables")
            assert "totalJPY" in definition["description"]
            assert "guests" in definition["parameters"]["properties"]
        else:
            assert [m["role"] for m in messages] == ["system", "user"]
            review = json.loads(messages[-1]["content"])
            assert review["question"] == case["question"]
            assert len(review["history"]) == len(calls)
            name = review["proposal"]["name"]
            if name == "party":
                assert '[["guests"]]' in review["description"]
                assert "tables" in review["description"] and "totalJPY" in review["description"]
                assert "Warehouse stock only" in review["description"]
                assert "booking" not in review["description"]
            if name == "page":
                assert "Opaque page token" in review["description"]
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
            step = str(result["totalJPY"] if isinstance(result, dict) else result[0])
        if step == "$truncatedAccept":
            return Item(choices=[Item(message=Item(content="accept", tool_calls=[]), finish_reason="length")])
        if step == "$invalidJson":
            reply = Item(tool_calls=[Item(function=Item(name="tables", arguments="{"))])
        elif isinstance(step, list):
            reply = Item(tool_calls=[Item(function=Item(name=step[0], arguments=json.dumps(step[1])))])
        else:
            reply = Item(content=step, tool_calls=[])
        return Item(choices=[Item(message=reply)])

    events = []
    logs = []

    class Capture(logging.Handler):
        def emit(self, record):
            logs.append(record.agent_inside)
            raise RuntimeError("logger unavailable")

    logger = logging.Logger("test", logging.DEBUG)
    logger.addHandler(Capture())
    agent = Agent(chat(create, model="offline"), logger=logger, tools=[tables, booking, page, party, warehouse])
    try:
        result = await agent.run(
            case["question"],
            context=context,
            on_progress=events.append,
            token_budget=case.get("tokenBudget"),
            instructions="a" * case["instructionBytes"] if "instructionBytes" in case else None,
        )
    except PermissionError:
        assert case["stop"] == "denied"
    else:
        assert result.finish_reason == case.get("stop", "completed") and result.text == case.get("text"), result
        assert result.limit_reason == case.get("limitReason")
        if result.limit_reason:
            assert result.total_tokens == 0
    if "logs" in case:
        assert [e["event"] for e in logs] == case["logs"]
        assert [e["verdict"] for e in logs if "verdict" in e] == ["arguments", "accept"]
        assert logs[4]["tool"] == "tables"
        assert all(e["durationMs"] >= 0 for e in logs)
        assert not any(secret in str(logs) for secret in ("guests", "20000", "private", "four"))
    if "events" in case:
        assert events == case["events"]
    assert calls == case["calls"] and not case["steps"]


cases = json.loads(Path(__file__).with_name("cases.json").read_text())
for case in cases:
    asyncio.run(check(case))
print("Python", len(cases), "shared cases passed")


async def read_metadata_does_not_enable_estimates():
    def stock() -> int:
        """Read stock"""
        return 123

    stock.in_chat = True

    class Model:
        def generate(self, question, *, tools, **kwargs):
            assert list(tools) == ["stock"]
            assert tools["stock"]["description"] == "Read stock"
            return {"text": "Which product?"}

    result = await Agent(Model(), tools=[tool()(stock)]).run("Stock?")
    assert result.text == "Which product?"


asyncio.run(read_metadata_does_not_enable_estimates())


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

        result = await Agent(chat(create, model="mock"), tools=[lookup]).run("find")
        assert result.finish_reason == "limit" and result.limit_reason == reason, result
        assert events == expected, events


asyncio.run(oversized_requests())


async def invalid_usage():
    class Model:
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}, 5

        def review(self, *args, **kwargs):
            return "intent", -4

    result = await Agent(Model(), tools=[tables]).run("Table for four?", token_budget=6)
    assert result.finish_reason == "limit" and result.total_tokens is None, result
    assert result.limit_reason == "token_budget"


asyncio.run(invalid_usage())


async def observation():
    events = []

    def record(stage):
        events.append(stage)
        raise OSError("export failed")

    def observe(stage):
        try:
            record(stage)
        except OSError:
            pass

    def fail(*args, **kwargs):
        raise RuntimeError("model failed")

    model = Item(generate=lambda *args, **kwargs: {"text": "ok"})
    agent = Agent(model)
    assert (await agent.run("Hello", on_progress=observe)).text == "ok"
    assert events == ["generate"]
    for callback, message in [(record, "export failed"), (observe, "model failed")]:
        try:
            await agent.run("Hello", on_progress=callback)
        except (RuntimeError, OSError) as error:
            assert str(error) == message
        else:
            raise AssertionError("Error swallowed")
        model.generate = fail


asyncio.run(observation())
