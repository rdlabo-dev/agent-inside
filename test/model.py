import asyncio
import json
from types import SimpleNamespace as Item
from typing import TypedDict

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
