import asyncio
import json
from pathlib import Path
from types import SimpleNamespace as Item

from agent_inside import Agent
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
        if isinstance(step, list):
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
        assert result.finish_reason == case.get("stop", "completed") and result.text == case.get("text"), (
            result
        )
    assert calls == case["calls"] and not case["steps"]


cases = json.loads(Path(__file__).with_name("cases.json").read_text())
for case in cases:
    asyncio.run(check(case))
print("Python", len(cases), "shared cases passed")
