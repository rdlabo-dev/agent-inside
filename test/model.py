import asyncio
import json
from types import SimpleNamespace as Item
from typing import TypedDict

from pydantic import BaseModel, field_validator

from agent_inside import Agent
from agent_inside.providers import chat
from tools import calls, tables


class Answer(TypedDict):
    total: int


async def main():
    count = 0

    def create(*, model, messages, tools=None, response_format=None):
        nonlocal count
        count += 1
        if count in (1, 5):
            assert "image_url" not in json.dumps(messages) and not response_format
            return Item(choices=[Item(message=Item(content="next", tool_calls=[]))])
        (attached,) = [row["content"] for row in messages if isinstance(row.get("content"), list)]
        assert attached[0]["text"] == "How much?"
        assert attached[1]["image_url"]["url"] == "data:image/png;base64,AQID"
        if tools:
            assert response_format["json_schema"]["schema"]["properties"]["total"]["type"] == "integer"
        else:
            assert response_format is None
        fn = Item(name="tables", arguments='{"guests":4}')
        reply = Item(
            tool_calls=[Item(function=fn)] if count == 2 else [], content='{"total":20000}' if tools else "accept"
        )
        return Item(choices=[Item(message=reply)], usage=Item(total_tokens=3))

    thread = Agent(chat(create, model="local"), tools=[tables]).thread()
    assert (await thread.run("Hello")).text == "next"
    result = await thread.run("How much?", output=Answer, images=[("image/png", bytes([1, 2, 3]))])
    assert result.output == {"total": 20000} and result.total_tokens == 9
    assert calls == [4]
    assert (await thread.run("Next")).text == "next"
    replies = iter(["{}", '{"total":20000}'])

    def repair(**kwargs):
        reply = next(replies)
        assert bool(kwargs.get("tools")) == (reply == "{}")
        return Item(choices=[Item(message=Item(content=reply, tool_calls=[]))])

    fixed = await Agent(chat(repair, model="local"), tools=[tables]).run("price", output=Answer)
    assert fixed.output == {"total": 20000}

    class Broken(BaseModel):
        total: int

        @field_validator("total")
        @classmethod
        def validate_total(cls, value):
            raise TypeError("validator failed")

    attempts = 0

    def valid(**kwargs):
        nonlocal attempts
        attempts += 1
        return Item(choices=[Item(message=Item(content='{"total":1}', tool_calls=[]))])

    assert (await Agent(chat(valid, model="local")).run("price", output=Broken)).finish_reason == "error"
    assert attempts == 1

    for text in ('{"total":"1"}', "bad", ""):

        def invalid(content=text, **kwargs):
            return Item(choices=[Item(message=Item(content=content, tool_calls=[]))])

        assert (await Agent(chat(invalid, model="local")).run("price", output=Answer)).finish_reason == "error"
    try:
        await thread.run("image", images=[("image/png", bytes(4194305))])
    except ValueError:
        pass
    else:
        raise AssertionError("oversize image")
    assert count == 5

    class Price(TypedDict):
        price: float

    def nonfinite(**kwargs):
        return Item(choices=[Item(message=Item(content='{"price":NaN}', tool_calls=[]))])

    bad = Agent(chat(nonfinite, model="local")).thread()
    assert (await bad.run("price", output=Price)).finish_reason == "error"
    assert bad._memory is None

    def many():
        for _ in range(17):
            yield "image/png", b"x"
        raise AssertionError("Unbounded consumption")

    try:
        await thread.run("many", images=many())
    except ValueError:
        pass
    else:
        raise AssertionError("Too many images")


asyncio.run(main())


async def guidance():
    seen = []

    def generate(question, **kwargs):
        seen.append(str((question, kwargs)))
        if len(seen) == 1:
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}
        return {"text": "20000"}

    def review(question, proposal, **kwargs):
        seen.append(str((question, kwargs)))
        return "accept", 2

    agent = Agent(Item(generate=generate), reviewer=Item(review=review), tools=[tables])
    thread = agent.thread()
    result = await thread.run(
        "For these guests?",
        instructions="Quote in JPY",
        ephemeral={"screen": "Table-42"},
        context={"key": "private-key"},
    )
    assert result.text == "20000" and len(seen) == 3
    assert all("Quote in JPY" in s and "Table-42" in s and "private-key" not in s for s in seen)
    try:
        await thread.run("Again", prior=[("spoof", "history")])
    except TypeError:
        pass
    else:
        raise AssertionError("A thread cannot replace its history")
    assert (await thread.run("Again", ephemeral={"text": "a" * 16384})).finish_reason == "limit"
    assert len(seen) == 3
    await thread.run("Again")
    assert "Table-42" not in seen[-1] and "Quote in JPY" not in seen[-1]
    await agent.run("And me?", prior=[("Prior request", "Prior answer")])
    assert "Prior answer" in seen[-1]
    room = 16384 - len('{"instructions":""}')
    assert (await agent.run("Near limit", instructions="a" * room)).finish_reason == "completed"
    assert (await agent.run("Too long", instructions="a" * (room + 1))).finish_reason == "limit"


asyncio.run(guidance())


async def rejected():
    calls.clear()
    model = Item(generate=lambda *a, **kw: ({"calls": [{"name": "tables", "args": {"guests": 4}}]}, 2))
    reviewer = Item(review=lambda *a, **kw: ("arguments", 3))
    result = await Agent(model, reviewer=reviewer, tools=[tables]).run("How many?", token_budget=5)
    assert result.finish_reason == "limit" and result.total_tokens == 5 and not calls


asyncio.run(rejected())
