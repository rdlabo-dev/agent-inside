import asyncio
import json
from pathlib import Path
from types import SimpleNamespace as Item

from agent_inside import Agent, tool
from agent_inside.providers import chat
from tools import booking, calls, tables


async def check(case):
    calls.clear()
    context = Item(allowed=case.get("allowed", True))

    def create(*, model, messages, tools=None):
        step = case["steps"].pop(0)
        assert messages[1]["content"] == case["question"]
        assert "privateNote" not in json.dumps(messages)
        if tools:
            assert any(t["function"]["name"] == "booking" for t in tools) == context.allowed
            definition = next(t["function"] for t in tools if t["function"]["name"] == "tables")
            assert "totalJPY" in definition["description"]
            assert "guests" in definition["parameters"]["properties"]
        else:
            assert json.loads(messages[-1]["content"])["proposal"]["name"]
            if step == "revoke":
                context.allowed = False
                step = "accept"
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

    agent = Agent(chat(create, model="offline"), tools=[tables, booking])
    try:
        result = await agent.run(case["question"], context=context)
    except PermissionError:
        assert case["stop"] == "denied"
    else:
        assert result.finish_reason == case.get("stop", "completed") and result.text == case.get("text"), result
    assert calls == case["calls"] and not case["steps"]


cases = json.loads(Path(__file__).with_name("cases.json").read_text())
for case in cases:
    asyncio.run(check(case))
print("Python", len(cases), "shared cases passed")


async def oversized_review():
    @tool()
    def lookup(query: str) -> str:
        raise AssertionError("Unreviewed lookup")

    lookup.__doc__ = "a" * 53000
    for query in ["b" * 13200, "🍷" * 3000]:
        calls = []

        def create(**request):
            calls.append(len(json.dumps(request).encode()))
            assert calls[-1] <= 65536, calls
            fn = Item(name="lookup", arguments=json.dumps({"query": query}))
            return Item(choices=[Item(message=Item(tool_calls=[Item(function=fn)]))])

        result = await Agent(chat(create, model="mock"), tools=[lookup]).run("find")
        assert result.finish_reason == "limit" and len(calls) == 1, calls


asyncio.run(oversized_review())


async def invalid_usage():
    class Model:
        def generate(self, *args, **kwargs):
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}, 5

        def review(self, *args, **kwargs):
            return "intent", -4

    result = await Agent(Model(), tools=[tables]).run("Table for four?", token_budget=6)
    assert result.finish_reason == "limit" and result.total_tokens is None, result


asyncio.run(invalid_usage())
