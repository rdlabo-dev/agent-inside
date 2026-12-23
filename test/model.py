import asyncio
import json
from types import SimpleNamespace as Item
from typing import Annotated, TypedDict
from unittest import TestCase

from agent_inside import Agent, tool
from agent_inside.providers import chat
from pydantic import AfterValidator, BaseModel, Field, field_validator
from thread import account
from tools import calls, tables
from turn import capture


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
        if tools:
            assert attached[0]["text"] == "How much?"
        else:
            data, instruction = attached[0]["text"].split("\n")
            assert instruction
            review = json.loads(data)
            assert review["agentBrief"] == "Answer in JSON"
            assert review["agentBrief"] not in messages[0]["content"]
            assert review["question"] == "How much?"
            assert review["history"] == [{"user": "Hello", "assistant": "next"}]
        assert attached[1]["image_url"]["url"] == "data:image/png;base64,AQID"
        assert attached[2]["input_audio"] == {"format": "wav", "data": "YQ=="}
        assert attached[3]["input_audio"] == {"format": "mp3", "data": "Yg=="}
        assert [v["file"]["filename"] for v in attached[4:]] == ["report.pdf", "document-5.pdf"]
        assert [v["file"]["file_data"] for v in attached[4:]] == [
            "data:application/pdf;base64,Yw==",
            "data:application/pdf;base64,ZA==",
        ]
        if tools:
            assert response_format["json_schema"]["schema"]["properties"]["total"]["type"] == "integer"
        else:
            assert response_format is None
        fn = Item(name="tables", arguments='{"guests":4}')
        reply = Item(
            tool_calls=[Item(function=fn)] if count == 2 else [], content='{"total":20000}' if tools else "accept"
        )
        return Item(choices=[Item(message=reply)], usage=Item(total_tokens=3))

    logger, turn = capture()
    thread = Agent(chat(create, model="local"), logger=logger, tools=[tables])
    rows = {}
    storage = account(rows)
    first = await thread.run("Hello", storage=storage)
    assert first.output == "next"
    result = await thread.run(
        "How much?",
        thread_id=first.thread_id,
        storage=storage,
        instructions="Answer in JSON",
        output=Answer,
        files=[
            ("IMAGE/PNG", bytes([1, 2, 3])),
            ("audio/wav", b"a"),
            ("audio/mpeg", b"b"),
            ("application/pdf", b"c", "report.pdf"),
            ("application/pdf", b"d"),
        ],
    )
    assert result.output == {"total": 20000} and turn["totalTokens"] == 9
    assert calls == [4]
    assert (await thread.run("Next", thread_id=first.thread_id, storage=storage)).output == "next"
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

    with TestCase().assertRaises(RuntimeError):
        await Agent(chat(valid, model="local")).run("price", output=Broken)
    assert attempts == 1

    for text in ('{"total":"1"}', "bad", ""):

        def invalid(content=text, **kwargs):
            return Item(choices=[Item(message=Item(content=content, tool_calls=[]))])

        with TestCase().assertRaises(RuntimeError):
            await Agent(chat(invalid, model="local")).run("price", output=Answer)
    try:
        await thread.run("unsupported", files=[("audio/ogg", b"x")])
    except ValueError:
        pass
    else:
        raise AssertionError("Unsupported audio was forwarded")
    assert count == 5

    class Price(TypedDict):
        price: float

    def nonfinite(**kwargs):
        return Item(choices=[Item(message=Item(content='{"price":NaN}', tool_calls=[]))])

    bad = Agent(chat(nonfinite, model="local"))
    invalid_rows = {}
    with TestCase().assertRaises(RuntimeError):
        await bad.run("price", output=Price, storage=account(invalid_rows))
    assert not invalid_rows

    class Bulk:
        def generate(self, question, *, files, **kwargs):
            assert files[0][2] == "dish.png" and len(files[1]) == 2
            assert len(files) == 18 and len(files[0][1]) == 4194305
            return {"text": "ok"}

    for filename in ("", "\u0085", "\u001c", 123, None):
        try:
            await Agent(Bulk()).run("bad", files=[("image/png", b"x", filename)])
        except TypeError as error:
            assert "filename" in str(error)
        else:
            raise AssertionError("Invalid filename accepted")

    payload = [("image/png", bytes(4194305), "dish.png")] + [("audio/wav", b"x")] * 17
    assert (await Agent(Bulk()).run("bulk", files=payload)).output == "ok"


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
    storage = account({})
    result = await agent.run(
        "For these guests?",
        storage=storage,
        instructions="Quote in JPY",
        ephemeral={"screen": "Table-42"},
        context={"key": "private-key"},
    )
    assert result.output == "20000" and len(seen) == 3
    assert all("Quote in JPY" in s and "Table-42" in s and "private-key" not in s for s in seen)
    try:
        await agent.run("Again", thread_id=result.thread_id, storage=storage, prior=[("spoof", "history")])
    except (ValueError, TypeError):
        pass
    else:
        raise AssertionError("accepted prior with threadId")
    with TestCase().assertRaises(RuntimeError):
        await agent.run("Again", thread_id=result.thread_id, storage=storage, ephemeral={"text": "a" * 16384})
    assert len(seen) == 3
    await agent.run("Again", thread_id=result.thread_id, storage=storage)
    assert "Table-42" not in seen[-1] and "Quote in JPY" not in seen[-1]
    await agent.run("And me?", prior=[("Prior request", "Prior answer")])
    assert "Prior answer" in seen[-1]
    rules = "業" * 8192
    assert (await agent.run("Rules", instructions=rules)).status == "completed"
    assert rules in seen[-1]


asyncio.run(guidance())


async def rejected():
    calls.clear()
    model = Item(generate=lambda *a, **kw: ({"calls": [{"name": "tables", "args": {"guests": 4}}]}, 2))
    reviewer = Item(review=lambda *a, **kw: ("arguments", 3))
    with TestCase().assertRaises(RuntimeError):
        logger, turn = capture()
        await Agent(model, logger=logger, reviewer=reviewer, tools=[tables]).run("How many?", token_budget=5)
    assert turn["limitReason"] == "token_budget" and turn["totalTokens"] == 5 and not calls


asyncio.run(rejected())


async def checked_input():
    transformations = []

    class Party(BaseModel):
        guests: list[str]

        @field_validator("guests", mode="before")
        @classmethod
        def include_host(cls, guests):
            transformations.append(list(guests))
            guests.append("host")
            return guests

    @tool()
    def seats(party: Party) -> int:
        """Count everyone attending."""
        return len(party.guests)

    def generate(question, *, history, **kwargs):
        if not history:
            return {"calls": [{"name": "seats", "args": {"party": {"guests": ["Alex"]}}}]}
        assert history[0]["result"] == 2
        return {"text": "Two seats"}

    def review(question, proposal, **kwargs):
        assert proposal["args"] == {"party": {"guests": ["Alex"]}}
        return "accept"

    model = Item(generate=generate, review=review)
    result = await Agent(model, tools=[seats]).run("Seats for Alex and the host?")
    assert result.output == "Two seats"
    assert transformations == [["Alex"]]


asyncio.run(checked_input())


async def changed_proposal():
    @tool()
    def lookup(ids: list[int]) -> int:
        """Look up the selected records."""
        raise AssertionError("A different proposal must not run")

    def generate(*args, **kwargs):
        return {"calls": [{"name": "lookup", "args": {"ids": [record_id]}}]}

    reviews = []

    def review(question, proposal, **kwargs):
        reviews.append(proposal)
        return "accept"

    agent = Agent(Item(generate=generate, review=review), tools=[lookup])
    for record_id in (2**64, 2**64 + 1):
        with TestCase().assertRaises(RuntimeError):
            await agent.run("Check these records")
        assert not reviews


asyncio.run(changed_proposal())


async def argument_boundaries():
    @tool()
    def amount(value: float) -> float:
        raise AssertionError("Non-finite value reached the tool")

    for literal in ("NaN", "Infinity", "-Infinity", "1e999"):
        attempts = []

        def create(*, raw=literal, **kwargs):
            attempts.append(1)
            if len(attempts) > 1:
                return Item(choices=[Item(message=Item(content="Try again", tool_calls=[]))])
            call = Item(function=Item(name="amount", arguments='{"value":' + raw + "}"))
            return Item(choices=[Item(message=Item(tool_calls=[call]))])

        result = await Agent(chat(create, model="local"), tools=[amount]).run("Check amount")
        assert result.output == "Try again" and len(attempts) == 2, result

    def answer(**kwargs):
        return Item(choices=[Item(message=Item(content="ok", tool_calls=[]))])

    model = chat(answer, model="local")
    for text in ("あ" * 15000, "🍷" * 11250):
        reply, _ = await model.generate("next", tools={}, system="", history=[{"user": text, "assistant": "ok"}])
        assert reply == {"text": "ok"}


async def transformed():
    class Opaque:
        def __eq__(self, other):
            raise ValueError("Not comparable")

    @tool()
    def lookup(
        flag: Annotated[int, AfterValidator(bool), Field(description="Original flag")],
        nested: Annotated[list[int], AfterValidator(lambda _: [1.0]), Field(description="Original count")],
        token: Annotated[int, AfterValidator(lambda _: Opaque()), Field(description="Original token")],
        keep: Annotated[str, Field(description="Unchanged field")],
    ) -> int:
        return 42

    def generate(*args, history, **kwargs):
        if history:
            return {"text": "42"}
        return {"calls": [{"name": "lookup", "args": {"flag": 1, "nested": [1], "token": 1, "keep": "yes"}}]}

    def review(question, proposal, *, description, **kwargs):
        if "name" in proposal:
            assert "Original" not in description and "Unchanged field" in description, description
        return "accept"

    assert (await Agent(Item(generate=generate, review=review), tools=[lookup]).run("Lookup")).output == "42"


asyncio.run(transformed())
asyncio.run(argument_boundaries())
