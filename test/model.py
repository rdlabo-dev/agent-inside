import asyncio
import json
import logging
from collections import deque
from dataclasses import InitVar, dataclass
from datetime import date, time, timedelta
from decimal import Decimal
from enum import Enum, IntEnum
from pathlib import Path
from time import perf_counter
from types import SimpleNamespace as Item
from typing import Annotated, Any, Callable, Iterable, Literal, NamedTuple, Sequence, TypedDict
from unittest import TestCase
from unittest.mock import AsyncMock

from agent_inside import Agent, AgentError, memory_storage, tool
from agent_inside._validation import dump_result
from agent_inside.providers import chat, create_google, create_openai
from pydantic import (
    AfterValidator,
    AliasChoices,
    AliasPath,
    BaseModel,
    ConfigDict,
    Field,
    Json,
    PlainSerializer,
    RootModel,
    SerializeAsAny,
    TypeAdapter,
    WithJsonSchema,
    computed_field,
    field_serializer,
    field_validator,
    model_serializer,
    model_validator,
)
from pydantic import Tag as UnionTag
from pydantic.dataclasses import dataclass as pydantic_dataclass
from pydantic_core import MISSING, core_schema
from tools import calls, tables
from turn import capture
from typing_extensions import TypeAliasType
from typing_extensions import TypedDict as TypedRecord


class Answer(TypedDict):
    total: int


async def main():
    count = 0

    def create(*, model, messages, tools=None, response_format=None):
        nonlocal count
        count += 1
        if count in (1, 4):
            assert "image_url" not in json.dumps(messages) and not response_format
            return Item(choices=[Item(message=Item(content="next", tool_calls=[]))])
        (attached,) = [row["content"] for row in messages if isinstance(row.get("content"), list)]
        assert tools and attached[0]["text"] == "How much?"
        assert "Answer in JSON" in messages[0]["content"]
        assert [m["content"] for m in messages[1:3]] == ["Hello", "next"]
        assert attached[1]["image_url"]["url"] == "data:image/png;base64,AQID"
        assert attached[2]["input_audio"] == {"format": "wav", "data": "YQ=="}
        assert attached[3]["input_audio"] == {"format": "mp3", "data": "Yg=="}
        assert [v["file"]["filename"] for v in attached[4:]] == ["report.pdf", "document-5.pdf"]
        assert [v["file"]["file_data"] for v in attached[4:]] == [
            "data:application/pdf;base64,Yw==",
            "data:application/pdf;base64,ZA==",
        ]
        assert response_format["json_schema"]["schema"]["properties"]["total"]["type"] == "integer"
        fn = Item(name="tables", arguments='{"guests":4}')
        reply = Item(tool_calls=[Item(function=fn)] if count == 2 else [], content='{"total":20000}')
        return Item(choices=[Item(message=reply)], usage=Item(prompt_tokens=2, completion_tokens=1, total_tokens=3))

    logger, turn = capture()
    thread = Agent(chat(create, model="local"), logger=logger, tools=[tables])
    storage = memory_storage()
    first = await thread.run("Hello", storage=storage)
    assert first.output == "next"
    result = await thread.run(
        "How much?",
        thread_id=first.thread_id,
        storage=storage,
        instructions="Answer in JSON",
        output=Answer,
        files=[
            {"media_type": "IMAGE/PNG", "data": bytes([1, 2, 3])},
            {"media_type": "audio/wav", "data": b"a"},
            {"media_type": "audio/mpeg", "data": b"b"},
            {"media_type": "application/pdf", "data": b"c", "filename": "report.pdf"},
            {"media_type": "application/pdf", "data": b"d"},
        ],
    )
    assert result.output == {"total": 20000} and turn["totalTokens"] == 6
    assert vars(result.usage) == {"requests": 2, "input_tokens": 4, "output_tokens": 2, "total_tokens": 6}
    restored = await thread.restore(first.thread_id, storage=storage)
    assert vars(restored.usage) == {"requests": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    assert json.loads(restored.output) == result.output
    typed = await thread.restore(first.thread_id, storage=storage, output=Answer)
    assert typed.output == result.output and typed.history == restored.history and typed.usage == restored.usage
    assert "usage" not in repr(await storage.load(first.thread_id))
    assert calls == [4]
    assert (await thread.run("Next", thread_id=first.thread_id, storage=storage)).output == "next"
    replies = iter(["{}", '{"total":20000}'])

    def repair(**kwargs):
        reply = next(replies)
        assert bool(kwargs.get("tools")) == (reply == "{}")
        return Item(choices=[Item(message=Item(content=reply, tool_calls=[]))])

    fixed = await Agent(chat(repair, model="local"), tools=[tables]).run("price", output=Answer)
    assert fixed.output == {"total": 20000}

    # Schema repair keeps tools available. Malformed calls still stop immediately.
    calls.clear()
    replies = iter(['{"guests":"privateNote"}', '{"guests":4}', None])

    def retry_call(*, messages, tools, **kwargs):
        assert tools and "privateNote" not in json.dumps(messages)
        args = next(replies)
        if args is None:
            return Item(choices=[Item(message=Item(content='{"total":20000}', tool_calls=[]))])
        if args == '{"guests":4}':
            assert "Wrong type: guests (integer)" in messages[0]["content"]
        else:
            # A provider may normalize its copy after accepting the request.
            tools[0]["function"]["parameters"]["properties"]["guests"]["type"] = "string"
        return Item(choices=[Item(message=Item(tool_calls=[Item(function=Item(name="tables", arguments=args))]))])

    result = await Agent(chat(retry_call, model="local"), tools=[tables]).run("Price for four?", output=Answer)
    assert result.output == {"total": 20000} and calls == [4]

    calls.clear()
    fn = Item(name="tables", arguments="{")
    invalid_call = AsyncMock(return_value=Item(choices=[Item(message=Item(tool_calls=[Item(function=fn)]))]))
    with TestCase().assertRaises(AgentError) as stopped:
        await Agent(chat(invalid_call, model="local"), tools=[tables]).run("Draft a booking", output=Answer)
    invalid_call.assert_awaited_once()
    assert stopped.exception.reason == "error" and not calls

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
        await thread.run("unsupported", files=[{"media_type": "audio/ogg", "data": b"x"}])
    except ValueError:
        pass
    else:
        raise AssertionError("Unsupported audio was forwarded")
    assert count == 4

    class Price(TypedDict):
        price: float

    async def unexpected_save(*args):
        raise AssertionError("Invalid output saved")

    guard = Item(load=storage.load, save=unexpected_save)
    for raw in ('{"price":NaN}', '{"price":NaN,"price":2}', '{"price":1,"price":2}'):

        def invalid_answer(*, text=raw, **kwargs):
            return Item(choices=[Item(message=Item(content=text, tool_calls=[]))])

        bad = Agent(chat(invalid_answer, model="local"))
        with TestCase().assertRaises(RuntimeError):
            await bad.run("price", output=Price, storage=guard)

    class Bulk:
        def generate(self, question, *, files, **kwargs):
            assert files[0]["filename"] == "dish.png" and len(files[1]) == 2
            assert len(files) == 18 and len(files[0]["data"]) == 4194305
            return {"text": "ok"}

    for invalid_files in ({}, "", b""):
        with TestCase().assertRaisesRegex(TypeError, "sequence of files"):
            await Agent(Bulk()).run("bad", files=invalid_files)

    for malformed in [
        ("image/png", b"x"),
        {"media_type": "image/png"},
        {"media_type": "image/png", "data": b"x", "name": "x"},
    ]:
        with TestCase().assertRaises(TypeError):
            await Agent(Bulk()).run("bad", files=[malformed])

    for filename in ("", "\u0085", "\u001c", 123, None):
        try:
            await Agent(Bulk()).run("bad", files=[{"media_type": "image/png", "data": b"x", "filename": filename}])
        except TypeError as error:
            assert "filename" in str(error)
        else:
            raise AssertionError("Invalid filename accepted")

    payload = [{"media_type": "image/png", "data": bytes(4194305), "filename": "dish.png"}] + [
        {"media_type": "audio/wav", "data": b"x"}
    ] * 17
    assert (await Agent(Bulk()).run("bulk", files=payload)).output == "ok"


asyncio.run(main())


async def restore_output():
    class Price(BaseModel):
        total: int = Field(alias="amount")

    class Number(BaseModel):
        total: float

    class Changed(BaseModel):
        total: Annotated[int, AfterValidator(lambda n: n + 1)]

    class Revoked(BaseModel):
        total: Annotated[int, AfterValidator(lambda n: access.clear() or n)]

    access = {"read"}

    @tool(enabled=lambda context: "read" in context)
    def lookup() -> str:
        """Read a price."""
        raise AssertionError("Unexpected tool call")

    model = Item(generate=AsyncMock(side_effect=[{"text": '{"amount":42}'}, {"text": '{"total":42}'}]))
    agent = Agent(model, tools=[lookup])
    storage = memory_storage()
    options = {"storage": storage, "context": access}
    result = await agent.stream("How much?", output=Price, **options).result
    key = result.thread_id
    before = await storage.load(key)
    saved = await agent.restore(key, output=Price, **options)
    assert saved.output == result.output == Price(amount=42)
    # JSON number schemas also accept integers serialized by TypeScript.
    assert (await agent.restore(key, output=Number, **options)).output == Number(total=42.0)
    with TestCase().assertRaises(AgentError) as error:
        await agent.restore(key, output=Changed, **options)
    assert error.exception.reason == "thread_conflict"
    with TestCase().assertRaises(PermissionError):
        await agent.restore(key, output=Revoked, **options)
    access.add("read")
    assert await storage.load(key) == before
    # Plain text can look identical to the last structured answer.
    await agent.run("Repeat that as text", thread_id=key, **options)
    with TestCase().assertRaises(AgentError) as error:
        await agent.restore(key, output=Price, **options)
    assert error.exception.reason == "thread_conflict" and model.generate.await_count == 2


asyncio.run(restore_output())


async def input_locations(*, by_alias=True, by_name=False):
    class Group(BaseModel):
        model_config = ConfigDict(loc_by_alias=by_alias, validate_by_name=by_name)
        guests: int = Field(alias="partySize")
        partySize: str = Field(alias="area")

    @tool()
    def seating(group: Group) -> str:
        """Look up seats."""
        raise AssertionError("Invalid group executed")

    args = {"group": {"partySize": 4, "area": 5}}
    if by_name:
        del args["group"]["area"]
    steps = [{"calls": [{"name": "seating", "args": args}]}, {"text": "Which area?"}]
    model = Item(generate=AsyncMock(side_effect=steps))
    await Agent(model, tools=[seating]).run("Seats for four?")
    hint = model.generate.await_args.kwargs["system"]
    assert "Invalid input for seating" in hint and "partySize" not in hint
    if by_alias and not by_name:
        assert "group.area (string)" in hint


asyncio.run(input_locations())
asyncio.run(input_locations(by_alias=False))
asyncio.run(input_locations(by_name=True))


async def measured_value():
    value = 1 + 2**-17

    @tool(enabled=True)
    def measure() -> float:
        """Read the measurement."""
        return value

    class Reading(BaseModel):
        measurement: float = value

    steps = [{"calls": [{"name": "measure", "args": {}}]}, {"text": "{}"}]
    agent = Agent(Item(generate=AsyncMock(side_effect=steps)), tools=[measure])
    storage = memory_storage()
    result = await agent.run("Check the measurement", storage=storage, output=Reading)
    saved = await agent.restore(result.thread_id, storage=storage, output=Reading)
    assert saved.output.measurement == result.output.measurement == value


asyncio.run(measured_value())


async def restore_seats():
    class EmptyAlias(BaseModel):
        model_config = ConfigDict(serialize_by_alias=True)
        seats: set[str] = Field(alias="")

    class Group(BaseModel):
        seats: set[str]

    class Unchanged(Group):
        @field_serializer("seats")
        def keep(self, seats) -> set[str]:
            return seats

    class Aliased(BaseModel):
        model_config = ConfigDict(serialize_by_alias=True)
        selected: frozenset[str] = Field(alias="seats")

    @dataclass
    class Reservation:
        seats: set[str]

    class Reordered(BaseModel):
        seats: Annotated[list[str], AfterValidator(lambda items: items[::-1])]

    class ReorderedAlias(BaseModel):
        model_config = ConfigDict(serialize_by_alias=True)
        selected: Annotated[list[str], AfterValidator(lambda items: items[::-1])] = Field(alias="seats")
        seats: set[str] = Field(default_factory=set, exclude=True)

    class Conditional(ReorderedAlias):
        seats: set[str] = Field(default_factory=set, exclude_if=bool)

    # A serializer can output an ordered list under a key that names a set.
    class Ranked(EmptyAlias):
        @model_serializer
        def ranking(self):
            return {"": sorted(self.seats)}

    class Computed(EmptyAlias):
        seats: set[str] = Field(alias="", exclude_if=bool)

        @computed_field(alias="")
        @property
        def ranking(self) -> list[str]:
            return sorted(self.seats)

    class Rooms(BaseModel):
        groups: dict[int, set[str]]

        @field_serializer("groups")
        def ranking(self, groups) -> dict[int, list[str]]:
            return {k: sorted(v) for k, v in groups.items()}

    # A different Python worker can enumerate the same set in a different order.
    store = memory_storage()
    model = Item(generate=AsyncMock())
    agent = Agent(model)

    async def save(data):
        model.generate.return_value = {"text": json.dumps(data)}
        return (await agent.run("Which seats?", storage=store, output=dict[str, Any])).thread_id

    async def reject(thread, schema):
        with TestCase().assertRaises(AgentError) as error:
            await agent.restore(thread, storage=store, output=schema)
        assert error.exception.reason == "thread_conflict"

    nested = await save({"booking": {"seats": ["A"]}})
    booking = await agent.restore(nested, storage=store, output=dict[str, RootModel[Reservation]])
    assert booking.output["booking"].root.seats == {"A"}

    for seats in (["B", "A"], ["A", "B"], ["A", "A"]):
        thread = await save({"seats": seats})
        empty = await save({"": seats})
        rooms = await save({"groups": {"1": seats}})
        if seats[0] == seats[1]:
            await reject(thread, Group)
            await reject(empty, EmptyAlias)
            await reject(rooms, dict[str, dict[int, set[str]]])
            continue
        for key, kind in ((thread, Group), (thread, Unchanged), (thread, Reservation), (empty, EmptyAlias)):
            assert (await agent.restore(key, storage=store, output=kind)).output.seats == {"A", "B"}
        selected = await agent.restore(thread, storage=store, output=Aliased)
        assert selected.output.selected == frozenset({"A", "B"})
        groups = await agent.restore(rooms, storage=store, output=dict[str, dict[int, set[str]]])
        assert groups.output == {"groups": {1: {"A", "B"}}}
        for kind in (Reordered, ReorderedAlias, Conditional):
            await reject(thread, kind)
        if seats != sorted(seats):
            await reject(empty, Ranked)
            ranked_model = Annotated[EmptyAlias, PlainSerializer(lambda v: {"": sorted(v.seats)})]
            await reject(await save({"x": {"": seats}}), dict[str, ranked_model | int])
            await reject(empty, Computed)
            await reject(rooms, Rooms)
            ranked = Annotated[set[str], PlainSerializer(sorted, return_type=list[str])]
            await reject(rooms, dict[str, dict[int, ranked | int]])


asyncio.run(restore_seats())


async def lookup_text(value, next_value):
    results = iter((value, next_value))
    sent = []

    @tool()
    def seat() -> Any:
        """Read seat"""
        return next(results)

    def create(**kwargs):
        sent.append(kwargs)
        call = Item(function=Item(name="seat", arguments="{}"))
        reply = Item(tool_calls=[call] if len(sent) % 2 else [], content="Window")
        return Item(choices=[Item(message=reply)])

    storage = memory_storage()
    agent = Agent(chat(create, model="local"), tools=[seat, tables])
    first = await agent.run("Which seat?", storage=storage)
    await agent.run("Check again", storage=storage, thread_id=first.thread_id)
    label = f"'{value}'"
    assert [[m["content"] for m in req["messages"] if m["role"] == "tool"] for req in sent[1:]] == [
        [label],
        [label],
        [label, json.dumps(next_value, ensure_ascii=False, separators=(",", ":"))],
    ]
    descriptions = {t["function"]["name"]: t["function"]["description"] for t in sent[0]["tools"]}
    assert descriptions["seat"] == "Read seat"
    assert "totalJPY" in descriptions["tables"]


for next_value in (12, False, {"seat": "窓側"}):
    asyncio.run(lookup_text(json.dumps(next_value, ensure_ascii=False), next_value))
asyncio.run(lookup_text("'12'", 12))
asyncio.run(lookup_text("", None))
asyncio.run(lookup_text('{ "seat": "窓側" }\n', None))


async def compact_history():
    reply = Item(tool_calls=[], content="OK")
    create = AsyncMock(return_value=Item(choices=[Item(index=0, message=reply)]))
    part = Item(thought=False, function_call=None, text="OK")
    candidate = Item(index=0, content=Item(parts=[part]), finish_reason="STOP")
    google = AsyncMock(return_value=Item(candidates=[candidate], prompt_feedback=None, usage_metadata=None))
    read = {"call": {"name": "seat", "args": {"area": "窓側, A: 1", "guests": 2}}, "result": {"seats": [1, 2]}}
    history = [{"user": "Which seat?", "assistant": "A1", "previousReads": [read]}, read]
    gemini = create_google(Item(models=Item(generate_content=google)))
    for model in [chat(create, model="local"), gemini("local")]:
        await model.generate("Check again", tools={}, system="", history=history)

    args = '{"area":"窓側, A: 1","guests":2}'
    result = '{"seats":[1,2]}'
    messages = create.call_args.kwargs["messages"]
    assert [m["tool_calls"][0]["function"]["arguments"] for m in messages if "tool_calls" in m] == [args, args]
    assert [m["content"] for m in messages if m["role"] == "tool"] == [result, result]
    row = f'"call":{{"name":"seat","args":{args}}},"result":{result}'
    contents = google.call_args.kwargs["contents"]
    assert contents[0]["parts"][1]["text"] == f'{{"previousRead":{{{row}}}}}'
    assert contents[-1]["parts"][1]["text"] == f"{{{row}}}"

    # Only the space between tokens goes. Separators, escapes and Unicode inside strings stay.
    text = 'a: 1, b\n\t"q" \\ 窓側 é e\u0301 \U0001f600 \u2028 \x00  '
    data = {text: text, "empty": [{}, [], ""], "atoms": [None, False, 0, -0.0, 1.0, 2**70], "nested": [[{"a": [1]}]]}
    for value in [data, {}, [], None, False, 0, "", text, '{"a": 1}']:
        read = {"call": {"name": "seat", "args": data}, "result": value}
        for model in [chat(create, model="local"), gemini("local")]:
            await model.generate("Check again", tools={}, system="", history=[read])
        messages = create.call_args.kwargs["messages"]
        (args,) = [m["tool_calls"][0]["function"]["arguments"] for m in messages if "tool_calls" in m]
        (result,) = [m["content"] for m in messages if m["role"] == "tool"]
        row = google.call_args.kwargs["contents"][-1]["parts"][1]["text"]
        assert args == json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        assert repr(json.loads(row)) == repr(read)
        if isinstance(value, str):
            assert result == f"'{value}'"
        else:
            assert repr(json.loads(result)) == repr(value)


asyncio.run(compact_history())


async def adapter_totals():
    async def create(**kwargs):
        return Item(choices=[Item(index=0, message=Item(content="OK", tool_calls=[]))], usage=Item(total_tokens=total))

    async def google(**kwargs):
        part = Item(thought=False, function_call=None, text="OK")
        candidate = Item(index=0, content=Item(parts=[part]), finish_reason="STOP")
        return Item(candidates=[candidate], prompt_feedback=None, usage_metadata=Item(total_token_count=total))

    openai = create_openai(Item(chat=Item(completions=Item(create=create))))
    gemini = create_google(Item(models=Item(generate_content=google)))
    for model in [chat(create, model="local"), openai("local"), gemini("local")]:
        for total in [3, None]:
            _, generated = await model.generate("Hello", tools={}, system="", history=[])
            assert generated == total


asyncio.run(adapter_totals())


async def adapter_limits():
    # Providers omit the unconstrained output schema. A custom model receives it in full.
    def lookup() -> Annotated[Any, WithJsonSchema({"$schema": "https://json-schema.org/draft/2020-12/schema"})]:
        """Look up a booking."""
        return "B42"

    tools = []
    for i in range(8):
        lookup.__name__ = f"lookup{i}"
        tools.append(tool()(lookup))

    def generate(question, *, history, **kwargs):
        return {"text": "Found"} if history else {"calls": [{"name": "lookup0", "args": {}}]}

    @tool()
    def guests() -> int:
        """Count guests."""
        return 2

    tools.append(guests)
    seed = Agent(Item(generate=generate), tools=tools)
    requests = []

    async def answer(**request):
        requests.append(json.dumps(request, ensure_ascii=False, separators=(",", ":")).encode())
        if "contents" in request:
            part = Item(thought=False, function_call=None, text="OK")
            return Item(candidates=[Item(content=Item(parts=[part]), finish_reason="STOP")], prompt_feedback=None)
        return Item(choices=[Item(message=Item(content="OK", tool_calls=[]))])

    async def follow_up(agent, rules):
        storage = memory_storage()
        first = await seed.run("Find it", storage=storage)
        await agent.run("Which booking?", storage=storage, thread_id=first.thread_id, instructions=rules)
        return requests.pop()

    @tool()
    def large(booking: str) -> Annotated[int, Field(description="x" * 65536)]:
        """Find a booking."""
        return 2

    for model in [chat(answer, model="local"), create_google(Item(models=Item(generate_content=answer)))("local")]:
        await Agent(model, tools=[large]).run("Find it")
        request = requests.pop()
        assert b"Find a booking." in request and b"booking" in request and b"Output:" not in request
        agent = Agent(model, tools=tools)
        small = await follow_up(agent, "x")
        rules = "x" * (65536 - len(small) + 1)
        exact = await follow_up(agent, rules)
        assert len(exact) == 65536 and b"B42" in exact
        reduced = await follow_up(agent, rules + "x")
        assert b"B42" not in reduced and b"Output:" in reduced
        await agent.run("Which booking?", instructions=rules)
        assert len(requests.pop()) < 65536
        with TestCase().assertRaises(AgentError) as stopped:
            await agent.run("Which booking?", instructions="x" * 65000)
        assert stopped.exception.limit_reason == "request_size" and not requests

    custom = Item(generate=AsyncMock())
    with TestCase().assertRaises(AgentError) as stopped:
        await Agent(custom, tools=tools).run("Which booking?", instructions="x" * 65000)
    assert stopped.exception.limit_reason == "request_size"
    custom.generate.assert_not_called()


asyncio.run(adapter_limits())


async def limit_precedence():
    create = AsyncMock()
    google = create_google(Item(models=Item(generate_content=create, generate_content_stream=create)))
    custom = Item(generate=create, generate_stream=create)
    for model in [chat(create, model="local"), google("local"), custom]:
        agent = Agent(model)
        for streaming in (False, True):
            for size, budget, expected in [
                (65500, 0, "request_size"),
                (65500, 1, "request_size"),
                (1, 0, "token_budget"),
            ]:
                options = dict(instructions="x" * size, token_budget=budget)
                with TestCase().assertRaises(AgentError) as stopped:
                    if streaming:
                        reply = agent.stream("ask", **options)
                        assert [event async for event in reply.stream] == []
                        await reply.result
                    else:
                        await agent.run("ask", **options)
                assert stopped.exception.limit_reason == expected
    create.assert_not_called()


asyncio.run(limit_precedence())


async def partial_usage():
    async def create(**kwargs):
        return Item(
            choices=[Item(message=Item(content="OK", tool_calls=[]))], usage=Item(prompt_tokens=5, total_tokens=7)
        )

    agent = Agent(chat(create, model="local"))
    result = await agent.stream("Hello").result
    assert vars(result.usage) == {"requests": 1, "input_tokens": 5, "output_tokens": None, "total_tokens": 7}
    custom = Agent(Item(generate=lambda *args, **kwargs: ({"text": "OK"}, 4)))
    result = await custom.run("Hello")
    assert vars(result.usage) == {"requests": 1, "input_tokens": None, "output_tokens": None, "total_tokens": 4}


asyncio.run(partial_usage())


async def usage_without_total():
    call = Item(function=Item(name="lookup", arguments="{}"))
    report = Item(prompt_tokens=2, completion_tokens=3)

    async def create(**kwargs):
        message = Item(content=None, tool_calls=[call]) if len(kwargs["messages"]) < 3 else Item(content="OK")
        return Item(choices=[Item(message=message)], usage=report)

    reads = 0

    @tool()
    def lookup() -> str:
        """Look up a booking."""
        nonlocal reads
        reads += 1
        return "B42"

    logger, _ = capture()
    agent = Agent(chat(create, model="local"), tools=[lookup], logger=logger)
    result = await agent.run("Find it", token_budget=100)
    assert vars(result.usage) == {"requests": 2, "input_tokens": 4, "output_tokens": 6, "total_tokens": 10}
    reads = 0
    report = Item(prompt_tokens=2)
    with TestCase().assertRaises(AgentError) as stopped:
        await agent.run("Find it", token_budget=100)
    assert stopped.exception.limit_reason == "token_budget" and reads == 1

    reads = 0
    report = Item(prompt_tokens=-1, completion_tokens=2, total_tokens=4)
    with TestCase().assertLogs(logger, logging.DEBUG) as logs, TestCase().assertRaises(AgentError) as stopped:
        await agent.run("Find it", token_budget=100)
    assert stopped.exception.limit_reason == "token_budget" and reads == 0
    assert [entry.agent_inside["event"] for entry in logs.records] == ["generate", "turn"]
    assert "tokens" not in logs.records[0].agent_inside


asyncio.run(usage_without_total())


async def streamed_usage():
    requests = []

    @tool()
    def lookup() -> str:
        """Look up a booking."""
        return "B42"

    async def gemini_stream(**kwargs):
        requests.append(kwargs)
        for report in reports[:-1]:
            yield Item(candidates=[], usage_metadata=report)
        call = Item(name="lookup", args={}) if len(requests) == 1 else None
        part = Item(function_call=call, text=None if call else "OK")
        candidate = Item(content=Item(parts=[part]), finish_reason="STOP")
        yield Item(candidates=[candidate], usage_metadata=reports[-1])

    async def chat_stream(**kwargs):
        requests.append(kwargs)
        first = len(requests) == 1
        call = Item(index=0, id="call", function=Item(name="lookup", arguments="{}"))
        delta = Item(content=None if first else "OK", tool_calls=[call] if first else None)
        yield Item(choices=[Item(delta=delta, finish_reason="tool_calls" if first else "stop")])
        for report in reports:
            yield Item(choices=[], usage=report)

    def google(prompt=None, answer=None, total=None, **extras):
        return Item(prompt_token_count=prompt, candidates_token_count=answer, total_token_count=total, **extras)

    def completion(prompt=None, answer=None, total=None):
        return Item(prompt_tokens=prompt, completion_tokens=answer, total_tokens=total)

    gemini = create_google(Item(models=Item(generate_content_stream=gemini_stream)))("local")
    for model, report in [(chat(chat_stream, model="local"), completion), (gemini, google)]:
        agent = Agent(model, tools=[lookup])
        full, total, partial = report(90, 15), report(total=110), report(90, 5)
        cases = [
            ((report(90, 10),), (90, 10, 100)),
            ((full, report(0, 0, 0)), (90, 15, 105)),
            ((report(90, 1, 91), report(answer=15)), (90, 15, 105)),
            ((report(90, 10, 100), Item()), (90, 10, 100)),
            ((report(90, 15, 7),), (90, 15, 105)),
            ((report(90), report(total=7)), (90, None, None)),
            ((total, report(total=1.5), report(total=5)), (None, None, 110)),
            ((report(-1, 2, 4),), (None, 2, None)),
            ((report(1, "2", 4),), (1, None, None)),
            ((total, report(total=2**53), report(20, 5, 25)), (20, 5, 110)),
            ((report(90, 5, -1),), (90, 5, None)),
            ((report(90, 5, 95), report(total="120")), (90, 5, None)),
            ((total, report(90, total=110)), (90, None, 110)),
            ((total, partial), (90, 5, 110)),
            ((partial, total), (90, 5, 110)),
            ((total, report(0, 0)), (0, 0, 110)),
            ((report(10, total=15), report(12)), (12, None, None)),
        ]
        if model is gemini:
            extra = google(tool_use_prompt_token_count=3, thoughts_token_count=4)
            cases.extend(
                [
                    ((full, extra), (93, 19, 112)),
                    ((extra, full), (93, 19, 112)),
                    ((google(90, total=90, thoughts_token_count=20),), (90, None, None)),
                    ((extra,), (None, None, None)),
                    ((full, google(total=7, tool_use_prompt_token_count=3, thoughts_token_count=4)), (93, 19, 112)),
                ]
            )
        for reports, expected in cases:
            requests.clear()
            with TestCase().assertRaises(AgentError) as stopped:
                await agent.stream("Find it", token_budget=100).result
            assert stopped.exception.limit_reason == "token_budget" and len(requests) == 1, reports

            requests.clear()
            result = await agent.stream("Find it").result
            usage = result.usage
            assert len(requests) == 2
            assert (usage.input_tokens, usage.output_tokens, usage.total_tokens) == tuple(
                None if count is None else count * 2 for count in expected
            ), reports
        # A later cumulative report can correct a malformed field before the stream ends.
        reports = (report(-1, 2, 4), report(2, 2, 4))
        requests.clear()
        result = await agent.stream("Find it", token_budget=10).result
        assert result.usage.total_tokens == 8
        reports = (full,)
        requests.clear()
        result = await agent.stream("Find it", token_budget=106).result
        assert len(requests) == 2 and result.usage.total_tokens == 210


asyncio.run(streamed_usage())


async def gemini_usage_parts():
    report = Item(
        prompt_token_count=5,
        tool_use_prompt_token_count=3,
        candidates_token_count=2,
        thoughts_token_count=4,
    )
    candidate = Item(content=Item(parts=[Item(thought=False, function_call=None, text="OK")]), finish_reason="STOP")
    response = Item(candidates=[candidate], prompt_feedback=None, usage_metadata=report)
    model = create_google(Item(models=Item(generate_content=AsyncMock(return_value=response))))("local")
    _, total = await model.generate("Hello", tools={}, system="", history=[])
    assert total == 14
    result = await Agent(model).run("Hello")
    assert vars(result.usage) == {"requests": 1, "input_tokens": 8, "output_tokens": 6, "total_tokens": 14}


asyncio.run(gemini_usage_parts())


async def guidance():
    seen = []

    def generate(question, **kwargs):
        seen.append(str((question, kwargs)))
        if len(seen) == 1:
            return {"calls": [{"name": "tables", "args": {"guests": 4}}]}
        return {"text": "20000"}

    agent = Agent(Item(generate=generate), tools=[tables])
    storage = memory_storage()
    result = await agent.run(
        "For these guests?",
        storage=storage,
        instructions="Quote in JPY",
        ephemeral={"screen": "Table-42", "clock": "app-clock"},
        time_zone="Asia/Tokyo",
        context={"key": "private-key"},
    )
    assert result.output == "20000" and len(seen) == 2
    assert all("Quote in JPY" in s and "Table-42" in s and "private-key" not in s for s in seen)
    assert all("Asia/Tokyo" in s and "app-clock" in s for s in seen)
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", time_zone="Invalid/Zone")
    guard = Item(load=AsyncMock())
    with TestCase().assertRaisesRegex(TypeError, "history"):
        await agent.run("Again", thread_id=result.thread_id, storage=guard, history=[("spoof", "history")])
    guard.load.assert_not_called()
    with TestCase().assertRaises(RuntimeError):
        await agent.run("Again", thread_id=result.thread_id, storage=storage, ephemeral={"text": "a" * 16384})
    assert len(seen) == 2
    await agent.run("Again", thread_id=result.thread_id, storage=storage)
    assert "Table-42" not in seen[-1] and "Quote in JPY" not in seen[-1] and "Asia/Tokyo" not in seen[-1]
    rules = "業" * 8192
    assert (await agent.run("Rules", instructions=rules)).status == "completed"
    assert rules in seen[-1]


asyncio.run(guidance())


async def failed_router():
    calls.clear()
    model = Item(generate=AsyncMock())
    router = Item(generate=AsyncMock(side_effect=RuntimeError("Router unavailable")))
    logger, turn = capture()
    agent = Agent(
        {k: model for k in ("routine", "reasoning", "advanced")}, router=router, logger=logger, tools=[tables]
    )
    with TestCase().assertRaisesRegex(RuntimeError, "Router unavailable"):
        await agent.run("How many?")
    assert turn["failed"] and "totalTokens" not in turn
    model.generate.assert_not_called()
    assert not calls


asyncio.run(failed_router())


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
        assert history[0]["call"]["args"] == {"party": {"guests": ["Alex"]}}
        return {"text": "Two seats"}

    model = Item(generate=generate)
    result = await Agent(model, tools=[seats]).run("Seats for Alex and the host?")
    assert result.output == "Two seats"
    assert transformations == [["Alex"]]


asyncio.run(checked_input())


async def managed_arguments():
    class Party(BaseModel):
        guests: int
        price: float
        deposit: Annotated[str, AfterValidator(float)]

    class Currency(Enum):
        YEN = "JPY"

    previews, writes = [], []

    def preview(**kwargs):
        previews.append(kwargs)
        return {"revision": "r1", "summary": "Reserve?", "changes": {"guests": kwargs["party"].guests}}

    @tool(id="reserve", preview=preview)
    def reserve(
        party: Party,
        day: date | None = None,
        start: time | None = None,
        duration: timedelta | None = None,
        currency: Currency | None = None,
        seats: tuple[int, int] | None = None,
    ) -> str:
        """Reserve two seats."""
        writes.append((party.guests, party.price, party.deposit, day, start, duration, currency, seats))
        return "Reserved"

    party = {"guests": 2, "price": 10, "deposit": "5"}
    args = dict(day="2026-12-25", start="19:30:00", duration="PT90M", currency="JPY", seats=[3, 4])
    call = {"calls": [{"name": "reserve", "args": args}]}
    storage = memory_storage()
    agent = Agent(Item(generate=AsyncMock(return_value=call)), tools=[reserve], version="1", limits={"max_steps": 1})
    for invalid in ({"guests": True}, {"price": "NaN"}, {"price": "1e999"}, {"deposit": "Infinity"}):
        args["party"] = {**party, **invalid}
        with TestCase().assertRaises(AgentError):
            await agent.run("Reserve", storage=storage, preview=False)
    assert not writes and not previews
    args["party"] = party
    offer = await agent.run("Reserve", storage=storage)
    assert offer.status == "pending" and not writes
    approved = await agent.run(action_id=offer.action_id, action="approve", storage=storage)
    assert approved.status == "executed"
    expected = (2, 10.0, 5.0, date(2026, 12, 25), time(19, 30), timedelta(minutes=90), Currency.YEN, (3, 4))
    assert writes == [expected]
    await agent.run("Reserve", storage=storage, preview=False)
    assert writes == [expected, expected]


asyncio.run(managed_arguments())


async def enum_arguments():
    class Guests(IntEnum):
        ONE = 1
        TWO = 2

    class Section(Enum):
        FRONT = 0
        BACK = 1

    class Table(BaseModel):
        section: Section = Field(alias="area")
        fallback: Annotated[bool, AfterValidator(lambda back: Section.BACK if back else Section.FRONT)]

    class Notify(Enum):
        YES = True
        NO = False

    @dataclass
    class Party:
        guests: Annotated[Guests, Field(alias="partySize")]

    class Booking(TypedRecord):
        guests: Annotated[Guests, Field(alias="partySize")]

    class Options(BaseModel):
        model_config = ConfigDict(use_enum_values=True)
        section: Section
        tier: Literal[1, 2]
        guests: Guests = Field(validation_alias=AliasChoices("partySize", "guests"))
        reserved: Guests = Field(validation_alias=AliasPath("party", "guests"))
        counts: set[Guests]
        alerts: frozenset[Notify]
        party_details: Party
        bookings: list[Booking]
        booking: Booking | None
        by_id: dict[int, Guests]
        seating: set[tuple[int, Guests]]
        metadata: Guests

    previews, writes = [], []

    def preview(guests, **kwargs):
        previews.append(guests)
        return {"revision": "1", "summary": "Move?", "changes": {"guests": guests.value}}

    @tool(id="move", preview=preview)
    def move(guests: Guests, tables: list[Table], notify: Notify, options: Options) -> str:
        """Move a party to a different section."""
        assert tables[0].fallback is Section.BACK and options.section == 0 and options.tier == 1
        assert options.guests == options.reserved == 1 and options.counts == {1, 2} and options.alerts == {True, False}
        writes.append((guests, tables[0].section, notify))
        return "Done"

    def create(**kwargs):
        call = Item(function=Item(name="move", arguments=json.dumps(args)))
        return Item(choices=[Item(message=Item(tool_calls=[call], content=None))])

    storage = memory_storage()
    agent = Agent(chat(create, model="local"), tools=[move], version="1", limits={"max_steps": 1})
    valid = {"guests": 1, "tables": [{"area": 0, "fallback": True}], "notify": True}
    options = {
        "section": 0,
        "tier": 1,
        "guests": 1,
        "party": {"guests": 1},
        "counts": [2, 1, 1],
        "alerts": [True, False],
        "party_details": {"partySize": 1},
        "bookings": [{"partySize": 1}],
        "booking": {"partySize": 1},
        "by_id": {"1": 2},
        "seating": [[3, 1]],
        "metadata": 1,
    }
    valid["options"] = options
    for invalid in (
        {"guests": True},
        {"tables": [{"area": False, "fallback": True}]},
        {"notify": 1},
        {"options": {**options, "section": False}},
        {"options": {**options, "tier": True}},
        {"options": {**options, "partySize": True}},
        {"options": {**options, "party": {"guests": True}}},
        {"options": {**options, "counts": [1, True]}},
        {"options": {**options, "alerts": [False, 0]}},
        {"options": {**options, "party_details": {"partySize": True}}},
        {"options": {**options, "bookings": [{"partySize": True}]}},
        {"options": {**options, "booking": {"partySize": True}}},
        {"options": {**options, "by_id": {"1": True}}},
        {"options": {**options, "by_id": {"1": 2, "01": 1}}},
        {"options": {**options, "seating": [[3, True]]}},
        {"options": {**options, "metadata": True}},
    ):
        args = {**valid, **invalid}
        for show in (True, False):
            with TestCase().assertRaises(AgentError):
                await agent.run("Move", storage=storage, preview=show)
    assert not previews and not writes
    args = valid
    offer = await agent.run("Move", storage=storage)
    assert offer.status == "pending" and not writes
    result = await agent.run(action_id=offer.action_id, action="approve", storage=storage)
    assert result.status == "executed" and writes == [(Guests.ONE, Section.FRONT, Notify.YES)]


asyncio.run(enum_arguments())


async def dictionary_arguments():
    class Slot(IntEnum):
        LUNCH = 1
        DINNER = 2

    type SlotId = Slot

    class Schedule(BaseModel):
        primary: SlotId
        quantities: Annotated[dict[SlotId, int] | dict[str, int], Field(union_mode="left_to_right")]
        due: dict[int, date] = Field(default_factory=lambda: {1: date(2026, 2, 1)}, validate_default=True)

    writes, previews = [], []

    def preview(batch, **kwargs):
        previews.append(batch)
        return {"revision": "1", "summary": "Adjust?", "changes": {"lines": len(batch.quantities)}}

    type SKU = int

    class Order(BaseModel):
        sku: SKU
        quantities: dict[SKU, int]
        counts: dict[Annotated[int, AfterValidator(abs)], int]
        prices: dict[int | None, int]

    storage = memory_storage()
    for kind, batch in (
        (Schedule, {"primary": 1, "quantities": {"1": 3, "2": 7}}),
        (Order, {"sku": 1, **dict.fromkeys(("quantities", "counts", "prices"), {"1": 3, "2": 7})}),
    ):

        @tool(id="inventory.adjust", preview=preview)
        def adjust(batch: kind) -> str:
            """Adjust stock."""
            writes.append(batch)
            return "Adjusted"

        args = {"batch": batch}
        model = Item(generate=AsyncMock(return_value={"calls": [{"name": "adjust", "args": args}]}))
        agent = Agent(model, tools=[adjust], version="1", limits={"max_steps": 1})
        if kind is Order:
            for field in ("quantities", "counts", "prices"):
                invalid = {**batch, field: {"1": 3, "01": 7}}
                args["batch"] = invalid
                for show in (True, False):
                    with TestCase().assertRaises(AgentError):
                        await agent.run("Adjust stock", storage=storage, preview=show)
                    with TestCase().assertRaises(ValueError):
                        await adjust(invalid, storage=storage, preview=show)
            assert not previews and not writes
            args["batch"] = batch
        offer = await agent.run("Adjust stock", storage=storage)
        assert offer.status == "pending" and len(previews) == 1 and not writes
        result = await agent.run(action_id=offer.action_id, action="approve", storage=storage)
        assert result.status == "executed" and len(writes) == 1 and previews == writes * 2
        if kind is Schedule:
            assert next(iter(writes[0].quantities)) is Slot.LUNCH
            assert writes[0].due == {1: date(2026, 2, 1)}
        else:
            assert writes[0].quantities == writes[0].counts == writes[0].prices == {1: 3, 2: 7}
        previews.clear()
        writes.clear()


asyncio.run(dictionary_arguments())


def lookup_model():
    call = {"calls": [{"name": "lookup", "args": {}}]}
    return Item(generate=AsyncMock(side_effect=[call, {"text": "ok"}]))


@dataclass(slots=True)
class Amount:
    price: float


async def dataclass_numbers():
    guard = Item(load=AsyncMock(return_value=None), save=AsyncMock(side_effect=AssertionError("Invalid result saved")))
    writes = []

    @tool(id="quote", preview=lambda **kwargs: {})
    def quote(price: Annotated[str, AfterValidator(lambda s: Amount(float(s)))]) -> str:
        """Check a supplied price."""
        writes.append(price)
        return "Saved"

    call = {"calls": [{"name": "quote", "args": {"price": "Infinity"}}]}
    model = Item(generate=AsyncMock(return_value=call))
    agent = Agent(model, tools=[quote], version="1", limits={"max_steps": 1})
    with TestCase().assertRaises(AgentError):
        await agent.run("Save price", storage=guard, preview=False)
    assert not writes
    call["calls"][0]["args"]["price"] = "10"
    result = await agent.run("Save price", storage=memory_storage(), preview=False)
    assert result.status == "executed" and writes == [Amount(10)]


asyncio.run(dataclass_numbers())


async def converted_result():
    class Price(BaseModel):
        amount: int = Field(gt=0)

        @field_validator("amount", mode="before")
        @classmethod
        def parse_amount(cls, value):
            if not isinstance(value, str):
                raise ValueError("Expected JPY amount")
            return int(value.removeprefix("JPY "))

    @tool()
    def lookup() -> Price:
        """Look up the total."""
        return Price(amount="JPY 500")

    model = lookup_model()
    await Agent(model, tools=[lookup]).run("Check price", storage=memory_storage())
    assert model.generate.await_args.kwargs["history"][-1]["result"] == {"amount": 500}


asyncio.run(converted_result())


async def literal_results():
    class Counts(TypedRecord):
        guests: Literal[False] | int
        seats: Literal[1, 2] | bool

    @tool(id="booking.lookup")
    def lookup() -> Counts:
        """Find the current counts."""
        return {"guests": 0, "seats": True}

    def check(counts):
        assert type(counts["guests"]) is int and counts["guests"] == 0 and counts["seats"] is True

    check(lookup())
    model = lookup_model()
    storage = memory_storage()
    agent = Agent(model, tools=[lookup])
    result = await agent.run("Check counts", storage=storage)
    check(model.generate.await_args.kwargs["history"][-1]["result"])
    check((await storage.load(result.thread_id))["messages"][-1]["tools"][-1]["output"])
    model.generate.side_effect = [{"text": '{"guests":0,"seats":true}'}]
    answer = await agent.run("Repeat counts", storage=storage, thread_id=result.thread_id, output=Counts)
    check(model.generate.await_args.kwargs["history"][-1]["previousReads"][0]["result"])
    check((await agent.restore(answer.thread_id, storage=storage, output=Counts)).output)


asyncio.run(literal_results())


async def invalid_results():
    class Count(BaseModel):
        guests: int = Field(gt=0)

    class Envelope(BaseModel):
        detail: Count

    class Quote(BaseModel):
        @computed_field
        def price(self) -> float:
            return float("nan")

    class MissingPrice(BaseModel):
        @computed_field
        def price(self) -> float:
            return None

    class MissingEnvelope(BaseModel):
        quote: MissingPrice

    class NullablePrice(BaseModel):
        @computed_field
        def price(self) -> float | None:
            return None

    class NullableEnvelope(BaseModel):
        quote: NullablePrice

    missing_number = Annotated[float, PlainSerializer(lambda _: None, return_type=float)]
    nullable_number = Annotated[float, PlainSerializer(lambda _: None, return_type=float | None)]
    serializations = 0

    def serialize_counted(_):
        nonlocal serializations
        serializations += 1
        return None

    counted_number = Annotated[float, PlainSerializer(serialize_counted, return_type=float)]

    price_type = Annotated[float, PlainSerializer(lambda n: n * 1e308, return_type=float)]

    class Converted(BaseModel):
        price: price_type = Field(serialization_alias="cost")

    class Bill(BaseModel):
        charge: Converted
        prices: list[price_type | None]

    class Wrapped(BaseModel):
        quote: Quote

    count = Count(guests=3)
    envelope = Envelope(detail=count)
    count.guests = -4
    guard = Item(load=AsyncMock(return_value=None), save=AsyncMock(side_effect=AssertionError("Invalid result saved")))
    for kind, value in (
        (dict[int | str, str], {1: "a", "1": "b"}),
        (dict[str, Any], {"price": float("inf")}),
        (Amount, Amount(float("inf"))),
        (Count, count),
        (Envelope, envelope),
        (price_type, 2.0),
        (Quote, Quote()),
        (MissingPrice, MissingPrice()),
        (MissingEnvelope, MissingEnvelope(quote=MissingPrice())),
        (Wrapped, Wrapped(quote=Quote())),
        (Bill, Bill(charge=Converted(price=2), prices=[None])),
        (Bill, Bill(charge=Converted(price=1), prices=[None, 2])),
    ):

        @tool()
        def lookup() -> kind:
            """Look up a booking."""
            return value

        model = lookup_model()
        with TestCase().assertRaises(ValueError):
            await Agent(model, tools=[lookup]).run("Check booking", storage=guard)
        model.generate.assert_awaited_once()

    @tool()
    def lookup() -> dict[int, str]:
        """Look up bookings by ID."""
        return {1: "a", 2: "b"}

    model = lookup_model()
    await Agent(model, tools=[lookup]).run("Check bookings")
    assert model.generate.await_args.kwargs["history"][-1]["result"] == {"1": "a", "2": "b"}

    @tool()
    def lookup() -> NullableEnvelope:
        """Look up an optional nested price."""
        return NullableEnvelope(quote=NullablePrice())

    model = lookup_model()
    await Agent(model, tools=[lookup]).run("Check optional price")
    assert model.generate.await_args.kwargs["history"][-1]["result"] == {"quote": {"price": None}}
    assert dump_result(TypeAdapter(nullable_number), 1.0) == "null"
    assert dump_result(TypeAdapter(dict[str, float | None]), {"price": None}) == '{"price":null}'
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(dict[str, missing_number]), {"price": 1.0})
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(counted_number), 1.0)
    assert serializations == 1
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[int, missing_number] | tuple[str, None]), (1, 1.0))

    missing_list = Annotated[int, PlainSerializer(lambda _: [None], return_type=list[float])]
    missing_union = Annotated[int, PlainSerializer(lambda _: None, return_type=int | float)]
    labeled = Annotated[int, UnionTag("i")] | Annotated[float, UnionTag("f")]
    missing_labeled = Annotated[int, PlainSerializer(lambda _: None, return_type=labeled)]
    missing_items = Annotated[int, PlainSerializer(lambda _: [None], return_type=list[float] | str)]
    for kind in (missing_list, missing_union, missing_labeled, missing_items):
        with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
            dump_result(TypeAdapter(kind), 1)

    # Object keys are strings. Keep Pydantic's spelling even for compound keys.
    for key_type, key in ((missing_number, 1.0), (tuple[missing_number, int], (1.0, 2))):
        adapter = TypeAdapter(dict[key_type, str])
        assert dump_result(adapter, {key: "ok"}) == adapter.dump_json({key: "ok"}).decode()

    # A serializer can run for a union branch that Pydantic later discards.
    fallback = TypeAdapter(tuple[missing_number, int] | tuple[float, str])
    assert dump_result(fallback, (1.0, "ok")) == '[1.0,"ok"]'

    assert dump_result(TypeAdapter(int | Literal[None]), None) == "null"
    shared_int = TypeAliasType("SharedInt", int)
    for number in (int, shared_int):
        nullable_pair = TypeAdapter(tuple[number, number] | tuple[None, None])
        assert dump_result(nullable_pair, (None, None)) == "[null,null]"

    numeric_pair = tuple[shared_int, shared_int | float]
    missing_second = Annotated[int, PlainSerializer(lambda _: (1, None), return_type=numeric_pair)]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_second), 1)

    prices = TypeAliasType("Prices", list[float])
    pair = tuple[prices, prices]
    missing_prices = Annotated[int, PlainSerializer(lambda _: ([None], [2.0]), return_type=pair)]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_prices), 1)
    optional_pair = TypeAdapter(pair | tuple[list[None], list[None]])
    assert dump_result(optional_pair, ([None], [None])) == "[[null],[null]]"

    class RenderIntermediate:
        @classmethod
        def __get_pydantic_core_schema__(cls, source, handler):
            return core_schema.int_schema(
                serialization=core_schema.wrap_serializer_function_ser_schema(
                    lambda value, render: str(render(None)),
                    schema=core_schema.float_schema(),
                    return_schema=core_schema.str_schema(),
                )
            )

    assert dump_result(TypeAdapter(RenderIntermediate), 1) == '"None"'

    class RenderPrice(BaseModel):
        price: missing_number

        @model_serializer(mode="wrap")
        def render(self, handler) -> str:
            return str(handler(self)["price"])

    assert dump_result(TypeAdapter(RenderPrice), RenderPrice(price=1)) == '"None"'

    class DefaultedNullable(BaseModel):
        price: nullable_number = 1.0

    class MissingRoot(RootModel[missing_number]):
        pass

    assert dump_result(TypeAdapter(DefaultedNullable), DefaultedNullable()) == '{"price":null}'

    price_alias = TypeAliasType("PriceAlias", float)

    class DefaultedAliasNullable(BaseModel):
        price: Annotated[price_alias, PlainSerializer(lambda _: None, return_type=float | None)] = 1.0
        other: price_alias = 2.0

    assert dump_result(TypeAdapter(DefaultedAliasNullable), DefaultedAliasNullable()) == '{"price":null,"other":2.0}'
    assert (
        dump_result(TypeAdapter(RootModel[list[int | None]] | list[int]), RootModel[list[int | None]]([None]))
        == "[null]"
    )
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(MissingRoot), MissingRoot(1.0))
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(list[missing_number] | None), [1.0])
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(list[missing_number] | tuple[float | None, float]), [1.0])
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(Iterable[missing_number]), iter([1.0]))
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(Json[missing_number]), 1.0)

    class SerializedBase(BaseModel):
        price: float

    class SerializedSub(SerializedBase):
        @field_serializer("price")
        def serialize_price(self, value) -> float | None:
            return None

    class SerializedBox(BaseModel):
        item: SerializeAsAny[SerializedBase]

    assert (
        dump_result(TypeAdapter(SerializedBox), SerializedBox(item=SerializedSub(price=1))) == '{"item":{"price":null}}'
    )

    class PolymorphicBase(BaseModel):
        model_config = ConfigDict(polymorphic_serialization=True)
        price: float

    class PolymorphicSub(PolymorphicBase):
        @field_serializer("price")
        def serialize_price(self, value) -> float | None:
            return None

    class PolymorphicBox(BaseModel):
        item: PolymorphicBase

    assert (
        dump_result(TypeAdapter(PolymorphicBox), PolymorphicBox(item=PolymorphicSub(price=1)))
        == '{"item":{"price":null}}'
    )

    class RuntimeMissingNullable(BaseModel):
        price: float | None
        note: Any

    class RequiredRuntimePrice(BaseModel):
        price: float

    assert (
        dump_result(
            TypeAdapter(RuntimeMissingNullable | RequiredRuntimePrice),
            RuntimeMissingNullable(price=None, note=MISSING),
        )
        == '{"price":null}'
    )

    class RequiredPrice(BaseModel):
        kind: Literal["required"]
        price: missing_number

    class OptionalPrice(BaseModel):
        kind: Literal["optional"]
        price: float | None

    DiscriminatedPrice = Annotated[RequiredPrice | OptionalPrice, Field(discriminator="kind")]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(DiscriminatedPrice), RequiredPrice(kind="required", price=1))
    assert (
        dump_result(TypeAdapter(DiscriminatedPrice), OptionalPrice(kind="optional", price=None))
        == '{"kind":"optional","price":null}'
    )
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(RequiredPrice | OptionalPrice), RequiredPrice(kind="required", price=1))

    class AliasedRequired(BaseModel):
        kind: Literal["required"] = Field(serialization_alias="type")
        price: missing_number

    class AliasedOptional(BaseModel):
        kind: Literal["optional"] = Field(serialization_alias="type")
        category: str = Field(serialization_alias="kind")
        price: float | None

    AliasedPrice = Annotated[AliasedRequired | AliasedOptional, Field(discriminator="kind")]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(AliasedPrice), AliasedRequired(kind="required", price=1), by_alias=True)
    assert (
        dump_result(
            TypeAdapter(AliasedPrice),
            AliasedOptional(kind="optional", category="required", price=None),
            by_alias=True,
        )
        == '{"type":"optional","kind":"required","price":null}'
    )

    class TransformedNullable(BaseModel):
        kind: Literal["lower"]
        price: float | None

        @field_serializer("kind")
        def upper_kind(self, kind):
            return kind.upper()

    class UpperNumeric(BaseModel):
        kind: Literal["LOWER"]
        price: float

    TransformedPrice = Annotated[TransformedNullable | UpperNumeric, Field(discriminator="kind")]
    assert (
        dump_result(TypeAdapter(TransformedPrice), TransformedNullable(kind="lower", price=None))
        == '{"kind":"LOWER","price":null}'
    )

    class OnlyPrice(BaseModel):
        price: missing_number

    class OnlyNote(BaseModel):
        note: str

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(OnlyPrice | OnlyNote), OnlyPrice(price=1))

    class NumericKind(BaseModel):
        kind: int
        price: missing_number

    class TextKind(BaseModel):
        kind: str
        price: float | None

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(NumericKind | TextKind), NumericKind(kind=2, price=1))
    assert (
        dump_result(TypeAdapter(NumericKind | TextKind), TextKind(kind="room", price=None))
        == '{"kind":"room","price":null}'
    )

    tagged_number = Annotated[missing_number, UnionTag("price")] | Annotated[int, UnionTag("count")]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tagged_number), 1.0)

    class ConditionalPrice(BaseModel):
        price: missing_number = Field(exclude_if=lambda value: value == 0)

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ConditionalPrice), ConditionalPrice(price=1))

    class TypedExtras(BaseModel):
        model_config = ConfigDict(extra="allow")
        __pydantic_extra__: dict[str, missing_number] = Field(init=False)

    class ExtraMissing(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: missing_number

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(TypedExtras), TypedExtras(price=1.0))
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ExtraMissing), ExtraMissing(price=1.0))

    class ExtraAliasedMissing(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: missing_number = Field(serialization_alias="cost")

    class ExtraComputedMissing(BaseModel):
        model_config = ConfigDict(extra="allow")

        @computed_field
        def price(self) -> float:
            return None

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ExtraAliasedMissing), ExtraAliasedMissing(price=1.0), by_alias=True)
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ExtraComputedMissing), ExtraComputedMissing(), by_alias=True)

    class ExtraConditionalMissing(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: missing_number = Field(exclude_if=lambda value: value == 0)

    class OmittedComputedExtra(BaseModel):
        model_config = ConfigDict(extra="allow")

        @computed_field(alias="amount")
        def price(self) -> float | MISSING:
            return MISSING

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ExtraConditionalMissing), ExtraConditionalMissing(price=1.0), by_alias=True)
    assert (
        dump_result(TypeAdapter(OmittedComputedExtra), OmittedComputedExtra(amount=None), by_alias=True)
        == '{"amount":null}'
    )

    class ConditionalAliasedExtra(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: float = Field(serialization_alias="amount", exclude_if=lambda value: value == 0)

    assert (
        dump_result(TypeAdapter(ConditionalAliasedExtra), ConditionalAliasedExtra(price=0, amount=None), by_alias=True)
        == '{"amount":null}'
    )

    class BeforeValidatorMissing(BaseModel):
        @model_validator(mode="before")
        @classmethod
        def normalize(cls, data):
            return data

        @computed_field
        def price(self) -> float:
            return None

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(BeforeValidatorMissing), BeforeValidatorMissing())

    @dataclass
    class InitNullable:
        price: float | None
        source: InitVar[str]

    class MissingNullable(BaseModel):
        price: float | None
        source: str | MISSING = MISSING

    class RequiredNumber(BaseModel):
        price: float

    for adapter, value in (
        (TypeAdapter(InitNullable | RequiredNumber), InitNullable(None, "api")),
        (TypeAdapter(MissingNullable | RequiredNumber), MissingNullable(price=None)),
    ):
        assert json.loads(dump_result(adapter, value))["price"] is None

    class ExplicitMissingNullable(BaseModel):
        price: float | None
        source: str | MISSING

    assert (
        dump_result(
            TypeAdapter(ExplicitMissingNullable | RequiredNumber),
            ExplicitMissingNullable(price=None, source=MISSING),
        )
        == '{"price":null}'
    )

    class AnyMissingNullable(BaseModel):
        price: float | None
        note: Any = MISSING

    assert (
        dump_result(TypeAdapter(AnyMissingNullable | RequiredNumber), AnyMissingNullable(price=None))
        == '{"price":null}'
    )

    class PresentMissingNumber(BaseModel):
        price: missing_number | MISSING = MISSING

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(PresentMissingNumber), PresentMissingNumber(price=1.0))

    maybe_missing = TypeAliasType("MaybeMissing", str | MISSING)

    class AliasedMissingNullable(BaseModel):
        price: float | None
        note: maybe_missing = MISSING
        source: maybe_missing = MISSING

    class ValidatedMissingNullable(BaseModel):
        price: float | None
        note: Annotated[maybe_missing, AfterValidator(lambda value: value)] = MISSING

    class ComputedMissingNullable(BaseModel):
        price: float | None

        @computed_field
        def note(self) -> str | MISSING:
            return MISSING

    for model, value in (
        (AliasedMissingNullable, AliasedMissingNullable(price=None)),
        (ValidatedMissingNullable, ValidatedMissingNullable(price=None)),
        (ComputedMissingNullable, ComputedMissingNullable(price=None)),
    ):
        assert dump_result(TypeAdapter(model | RequiredNumber), value) == '{"price":null}'

    class PriceValue(BaseModel):
        price: float

    class PublicPriceValue(BaseModel):
        price: float | None

    class SerializedBoxValue(BaseModel):
        item: PriceValue

        @field_serializer("item")
        def serialize_item(self, value):
            return PublicPriceValue(price=None)

    assert (
        dump_result(TypeAdapter(SerializedBoxValue), SerializedBoxValue(item=PriceValue(price=1.0)))
        == '{"item":{"price":null}}'
    )

    number_or_none = Annotated[
        float,
        PlainSerializer(lambda value: None if value == 1 else value, return_type=float),
    ]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(
            TypeAdapter(dict[str, number_or_none] | dict[str, str | None]),
            {"a": 1.0, "b": 2.0},
        )
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(list[missing_number] | date), [1.0])
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(
            TypeAdapter(dict[Literal["price"], missing_number] | dict[Literal["note"], str | None]),
            {"price": 1.0},
        )
    assert (
        dump_result(
            TypeAdapter(dict[Literal["price"], missing_number] | dict[Literal["note"], str | None]),
            {"note": None},
        )
        == '{"note":null}'
    )
    assert dump_result(TypeAdapter(dict[Literal[1], float | None] | dict[str, float]), {1: None}) == '{"1":null}'

    key_alias = TypeAliasType("KeyAliasId", int)

    class SharedKeyAlias(BaseModel):
        items: dict[key_alias, float]
        count: key_alias

    assert (
        dump_result(TypeAdapter(SharedKeyAlias), SharedKeyAlias(items={1: 1.5}, count=2))
        == '{"items":{"1":1.5},"count":2}'
    )

    strict_key_alias = TypeAliasType("StrictKeyAliasInt", int)
    strict_key_type = tuple[
        dict[strict_key_alias, int],
        tuple[str, missing_number] | tuple[strict_key_alias, None],
    ]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(strict_key_type), ({1: 1}, ("123", 1.0)))
    assert dump_result(TypeAdapter(strict_key_type), ({1: 1}, (5, None))) == '[{"1":1},[5,null]]'

    assert dump_result(TypeAdapter(dict[None, float | None] | dict[str, float]), {None: None}) == '{"None":null}'
    assert dump_result(TypeAdapter(dict[None | int, float | None] | dict[str, float]), {None: None}) == '{"None":null}'
    assert dump_result(TypeAdapter(dict[None | int, float | None] | dict[str, float]), {1: None}) == '{"1":null}'

    shared_nullable_key = TypeAliasType("SharedNullableKey", None | int)
    nullable_key_type = tuple[shared_nullable_key, dict[shared_nullable_key, float | None] | dict[str, float]]
    assert dump_result(TypeAdapter(nullable_key_type), (0, {None: None})) == '[0,{"None":null}]'
    assert dump_result(TypeAdapter(nullable_key_type), (0, {1: None})) == '[0,{"1":null}]'

    class ConsumedConditional(BaseModel):
        model_config = ConfigDict(extra="allow", populate_by_name=True)
        price: missing_number = Field(
            validation_alias="amount", serialization_alias="amount", exclude_if=lambda value: value == 0
        )

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ConsumedConditional), ConsumedConditional(amount=1.0), by_alias=True)

    class ShadowedConditional(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: missing_number = Field(
            validation_alias=AliasChoices("amount", "cost"),
            serialization_alias="cost",
            exclude_if=lambda value: value == 0,
        )

    assert (
        dump_result(TypeAdapter(ShadowedConditional), ShadowedConditional(amount=0, cost=None), by_alias=True)
        == '{"cost":null}'
    )

    class NamedExtraConditional(BaseModel):
        model_config = ConfigDict(extra="allow", validate_by_name=True)
        price: missing_number = Field(validation_alias="amount", exclude_if=lambda value: value == 0)

    assert (
        dump_result(TypeAdapter(NamedExtraConditional), NamedExtraConditional(amount=0, price=None)) == '{"price":null}'
    )

    class DecimalTag(Enum):
        x = Decimal("1.2")

    missing_decimal_enum = Annotated[DecimalTag, PlainSerializer(lambda _: None, return_type=DecimalTag)]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_decimal_enum), DecimalTag.x)
    assert dump_result(TypeAdapter(DecimalTag), DecimalTag.x) == '"1.2"'

    assert (
        dump_result(TypeAdapter(dict[tuple[int, int], float | None] | dict[str, float]), {(1, 2): None})
        == '{"1,2":null}'
    )

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[int, missing_number] | tuple[Literal[True], None]), (1, 1.0))

    class MillisecondTemporal(BaseModel):
        model_config = ConfigDict(ser_json_temporal="milliseconds")
        moment: time
        price: float | None

    assert (
        dump_result(TypeAdapter(MillisecondTemporal), MillisecondTemporal(moment=time(12, 0), price=None))
        == '{"moment":43200000.0,"price":null}'
    )

    class NumericTemporal(BaseModel):
        moment: float
        price: float

    assert (
        dump_result(
            TypeAdapter(MillisecondTemporal | NumericTemporal), MillisecondTemporal(moment=time(12), price=None)
        )
        == '{"moment":43200000.0,"price":null}'
    )

    exact_literal_union = tuple[Literal[1], missing_number] | tuple[Literal[2, "x"], None]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(exact_literal_union), (1, 1.0))
    assert dump_result(TypeAdapter(exact_literal_union), (2, None)) == "[2,null]"

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[int, missing_number] | tuple[date, None]), (1, 1.0))

    class SecondsTemporal(BaseModel):
        model_config = ConfigDict(ser_json_temporal="seconds")
        moment: time
        price: float | None

    assert (
        dump_result(TypeAdapter(SecondsTemporal), SecondsTemporal(moment=time(12, 0), price=None))
        == '{"moment":43200.0,"price":null}'
    )

    missing_decimal_literal = Annotated[
        Literal[Decimal("1.2")], PlainSerializer(lambda _: None, return_type=Literal[Decimal("1.2")])
    ]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_decimal_literal), Decimal("1.2"))

    shared_return = TypeAliasType("SharedReturn", float)
    shared_input = TypeAliasType(
        "SharedInput", Annotated[float, PlainSerializer(lambda value: value, return_type=shared_return)]
    )

    class SharedReferenceResult(BaseModel):
        x: shared_input
        y: shared_input

        @computed_field
        def price(self) -> float:
            return None

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(SharedReferenceResult), SharedReferenceResult(x=1, y=2))

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[bool, missing_number] | tuple[Literal[1, "x"], None]), (True, 1.0))
    assert dump_result(TypeAdapter(tuple[bool, missing_number] | tuple[Literal[1, "x"], None]), (1, None)) == "[1,null]"

    class BytesTag(Enum):
        x = b"x"

    class BytesTaggedNullable(BaseModel):
        tag: BytesTag
        price: float | None

    class PlainRequired(BaseModel):
        tag: str
        price: float

    assert (
        dump_result(TypeAdapter(BytesTaggedNullable | PlainRequired), BytesTaggedNullable(tag=BytesTag.x, price=None))
        == '{"tag":"x","price":null}'
    )

    class ExplodingTag(Enum):
        a = "a"

        @classmethod
        def _missing_(cls, value):
            raise RuntimeError("Unexpected member")

    class EnumRequired(BaseModel):
        tag: ExplodingTag
        price: float

    class NoneRequired(BaseModel):
        tag: str
        price: None

    assert (
        dump_result(TypeAdapter(EnumRequired | NoneRequired), NoneRequired(tag="custom", price=None))
        == '{"tag":"custom","price":null}'
    )

    class PlainTag(Enum):
        red = "red"

    class EnumTaggedNullable(BaseModel):
        kind: Literal["a"]
        color: Literal[PlainTag.red]
        price: float | None

    class OtherRequired(BaseModel):
        kind: Literal["b"]
        price: float

    assert (
        dump_result(
            TypeAdapter(EnumTaggedNullable | OtherRequired),
            EnumTaggedNullable(kind="a", color=PlainTag.red, price=None),
        )
        == '{"kind":"a","color":"red","price":null}'
    )

    missing_literal = Annotated[Literal[1], PlainSerializer(lambda _: None, return_type=Literal[1])]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_literal), 1)

    class NumericTag(Enum):
        one = 1

    missing_numeric_enum = Annotated[NumericTag, PlainSerializer(lambda _: None, return_type=NumericTag)]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_numeric_enum), NumericTag.one)

    missing_decimal = Annotated[Decimal, PlainSerializer(lambda _: None, return_type=Decimal)]
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(missing_decimal), Decimal("1.2"))
    assert dump_result(TypeAdapter(Decimal), Decimal("2.5")) == '"2.5"'

    nested_converging = TypeAliasType("NestedConverging0", missing_number)
    for index in range(1, 19):
        current = nested_converging
        first = TypeAliasType(f"NestedConvergingFirst{index}", list[current] | str)
        second = TypeAliasType(f"NestedConvergingSecond{index}", list[current] | int)
        nested_converging = TypeAliasType(f"NestedConverging{index}", first | second)
    nested_value = 1.0
    for _ in range(18):
        nested_value = [nested_value]
    started = perf_counter()
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(nested_converging), nested_value)
    assert perf_counter() - started < 0.5

    class NumericRecord(TypedDict):
        price: missing_number

    class NullableRecord(TypedDict):
        price: float | None
        note: str

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(NumericRecord | NullableRecord), {"price": 1.0})

    shared = TypeAliasType("SharedPrice0", list[int | None])
    for index in range(1, 22):
        previous = shared
        shared = TypeAliasType(f"SharedPrice{index}", previous | TypeAliasType(f"SharedChoice{index}", previous))
    started = perf_counter()
    assert dump_result(TypeAdapter(shared), [None]) == "[null]"
    assert perf_counter() - started < 0.5

    converging = TypeAliasType("ConvergingPrice0", list[int | None])
    for index in range(1, 24):
        previous = converging
        first = TypeAliasType(f"ConvergingFirst{index}", previous | str)
        second = TypeAliasType(f"ConvergingSecond{index}", previous | int)
        converging = TypeAliasType(f"ConvergingPrice{index}", first | second)
    started = perf_counter()
    assert dump_result(TypeAdapter(converging), [None]) == "[null]"
    assert perf_counter() - started < 0.5

    invalid_converging = TypeAliasType("InvalidConverging0", list[missing_number] | None)
    for index in range(1, 24):
        previous = invalid_converging
        first = TypeAliasType(f"InvalidConvergingFirst{index}", previous | str)
        second = TypeAliasType(f"InvalidConvergingSecond{index}", previous | int)
        invalid_converging = TypeAliasType(f"InvalidConverging{index}", first | second)
    started = perf_counter()
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(invalid_converging), [1.0])
    assert perf_counter() - started < 0.5

    shared_serialized = TypeAliasType("SharedSerializedPrice", missing_number)
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[shared_serialized, shared_serialized]), (1.0, 2.0))

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[str, missing_number] | tuple[int, None]), ("123", 1.0))

    long_shared = TypeAliasType("LongSharedPrice0", list[int | None])
    for index in range(12):
        left = TypeAliasType(f"LongSharedLeft{index}", long_shared | str)
        right = TypeAliasType(f"LongSharedRight{index}", long_shared | int)
        long_shared = TypeAliasType(f"LongSharedPrice{index + 1}", left | right)
    started = perf_counter()
    assert dump_result(TypeAdapter(long_shared), [1] * 10_000 + [None]).endswith(",null]")
    assert perf_counter() - started < 0.5

    wide_tuple = tuple[(int | None,) * 2_000]
    started = perf_counter()
    assert dump_result(TypeAdapter(wide_tuple), (None,) * 2_000).startswith("[null")
    assert perf_counter() - started < 0.5

    field_shared = TypeAliasType("FieldSharedPrice0", float)
    for index in range(21):
        previous = field_shared
        field_shared = TypeAliasType(
            f"FieldSharedPrice{index + 1}",
            previous | TypeAliasType(f"FieldSharedChoice{index}", previous),
        )

    class SharedFieldResult(BaseModel):
        price: field_shared
        note: int | None

    started = perf_counter()
    assert (
        dump_result(TypeAdapter(SharedFieldResult), SharedFieldResult(price=1.0, note=None))
        == '{"price":1.0,"note":null}'
    )
    assert perf_counter() - started < 0.5

    conditional_shared = TypeAliasType("ConditionalShared0", float)
    for index in range(21):
        previous = conditional_shared
        conditional_shared = TypeAliasType(
            f"ConditionalShared{index + 1}", previous | TypeAliasType(f"ConditionalChoice{index}", previous)
        )
    conditional_type = Annotated[
        conditional_shared,
        PlainSerializer(lambda _: None, return_type=float, when_used="unless-none"),
    ]
    adapter = TypeAdapter(conditional_type)
    started = perf_counter()
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(adapter, 1.0)
    assert perf_counter() - started < 0.5

    validated_nullable = Annotated[
        int, AfterValidator(lambda value: value), PlainSerializer(lambda _: None, return_type=int | None)
    ]

    class ValidatedNullable(BaseModel):
        price: validated_nullable = 1

    assert dump_result(TypeAdapter(ValidatedNullable), ValidatedNullable()) == '{"price":null}'

    class Tag(str, Enum):
        A = "a"

    assert dump_result(TypeAdapter(tuple[Literal[Tag.A], int | None] | tuple[str, int]), (Tag.A, None)) == '["a",null]'

    class ExcludedAlias(BaseModel):
        model_config = ConfigDict(extra="allow", serialize_by_alias=True)
        price: int = Field(serialization_alias="amount", exclude=True)

    assert dump_result(TypeAdapter(ExcludedAlias), ExcludedAlias(price=1, amount=None)) == '{"amount":null}'

    class DefinitionPayload(BaseModel):
        payload: dict = {"type": "definitions", "definitions": None}
        note: str | None = None

    assert (
        dump_result(TypeAdapter(DefinitionPayload), DefinitionPayload())
        == '{"payload":{"type":"definitions","definitions":null},"note":null}'
    )

    @pydantic_dataclass
    class ComputedPrice:
        @computed_field
        def price(self) -> float:
            return None

    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(ComputedPrice), ComputedPrice())

    assert (
        dump_result(TypeAdapter(tuple[str | None, *tuple[int, ...]] | tuple[int, int, int]), (None, 1, 2))
        == "[null,1,2]"
    )
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(tuple[tuple[missing_number, ...]]), ((1.0,),))
    assert (
        dump_result(
            TypeAdapter(tuple[tuple[int, ...], float | None] | tuple[list[int], float]),
            ((1, 2), None),
        )
        == "[[1,2],null]"
    )

    class NumberPair(NamedTuple):
        price: missing_number
        note: str

    for adapter, value in (
        (TypeAdapter(NumberPair), NumberPair(1.0, "ok")),
        (TypeAdapter(deque[missing_number]), deque([1.0])),
        (TypeAdapter(Sequence[missing_number]), [1.0]),
    ):
        with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
            dump_result(adapter, value)

    class AliasedMissing(BaseModel):
        model_config = ConfigDict(serialize_by_alias=True)
        price: missing_number = Field(serialization_alias="amount")

    class NestedAliasedMissing(BaseModel):
        inner: AliasedMissing

    class MixedAliasedInner(BaseModel):
        model_config = ConfigDict(serialize_by_alias=True)

        @computed_field(alias="total")
        def price(self) -> float:
            return None

    class MixedAliasedOuter(BaseModel):
        inner: MixedAliasedInner = Field(serialization_alias="nested")

    for adapter, value in (
        (TypeAdapter(AliasedMissing), AliasedMissing(price=1.0)),
        (TypeAdapter(NestedAliasedMissing), NestedAliasedMissing(inner=AliasedMissing(price=1.0))),
        (TypeAdapter(MixedAliasedOuter), MixedAliasedOuter(inner=MixedAliasedInner())),
    ):
        with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
            dump_result(adapter, value)

    class TaxNullable(BaseModel):
        price: float | None
        tax: float = Field(multiple_of=0.1)

    class TaxRequired(BaseModel):
        price: float
        tax: float = Field(multiple_of=0.1)

    accepted = dump_result(TypeAdapter(TaxNullable | TaxRequired), TaxNullable(price=None, tax=0.1 + 0.2))
    assert json.loads(accepted)["price"] is None

    default_serializations = 0

    def serialize_default(value):
        nonlocal default_serializations
        default_serializations += 1
        return value

    class DefaultedInner(BaseModel):
        value: Annotated[int, PlainSerializer(serialize_default)]

    class DefaultedOuter(BaseModel):
        inner: DefaultedInner = DefaultedInner(value=1)
        values: list[int | None]

    class ExtraAliased(BaseModel):
        model_config = ConfigDict(extra="allow")
        price: int = Field(serialization_alias="amount")

    assert (
        dump_result(TypeAdapter(DefaultedOuter), DefaultedOuter(values=[None]))
        == '{"inner":{"value":1},"values":[null]}'
    )
    assert default_serializations == 1
    assert dump_result(TypeAdapter(ExtraAliased), ExtraAliased(price=1, amount=None)) == '{"price":1,"amount":null}'

    unrepresentable_number = Annotated[int, PlainSerializer(lambda _: None, return_type=Callable | None)]
    assert dump_result(TypeAdapter(list[unrepresentable_number]), [1]) == "[null]"

    class NullableCallback(BaseModel):
        price: float | None
        callback: Callable | None = None

    class RequiredPrice(BaseModel):
        price: float

    assert (
        dump_result(TypeAdapter(list[NullableCallback | RequiredPrice]), [NullableCallback(price=None)])
        == '[{"price":null,"callback":null}]'
    )

    class CollidingAlias(BaseModel):
        other: float | None = Field(serialization_alias="x")
        price: float = Field(serialization_alias="x", exclude_if=lambda value: value == 2)

    assert (
        dump_result(TypeAdapter(list[CollidingAlias]), [CollidingAlias(price=2, other=None)], by_alias=True)
        == '[{"x":null}]'
    )

    class RecursiveNode(BaseModel):
        child: "RecursiveNode | None" = None

    class RecursiveQuote(BaseModel):
        @computed_field
        def price(self) -> float:
            return None

    class RecursiveResult(BaseModel):
        tree: RecursiveNode
        quote: RecursiveQuote

    node = RecursiveNode()
    for _ in range(32):
        node = RecursiveNode(child=node)
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(RecursiveResult), RecursiveResult(tree=node, quote=RecursiveQuote()))

    class RecursivePricedNode(BaseModel):
        child: "RecursivePricedNode | None" = None

        @computed_field
        def price(self) -> float:
            return None

    priced_node = RecursivePricedNode()
    for _ in range(32):
        priced_node = RecursivePricedNode(child=priced_node)
    with TestCase().assertRaisesRegex(ValueError, "Expected a finite number"):
        dump_result(TypeAdapter(RecursivePricedNode), priced_node)

    class Aliased(Converted):
        model_config = ConfigDict(serialize_by_alias=True)

    for output, data in (
        (Converted, {"price": 2}),
        (Aliased, {"price": 2}),
        (Bill, {"charge": {"price": 2}, "prices": [None]}),
        (Bill, {"charge": {"price": 1}, "prices": [None, 2]}),
    ):
        model = Item(generate=AsyncMock(return_value={"text": json.dumps(data)}))
        with TestCase().assertRaises(AgentError):
            await Agent(model).run("What price?", output=output, storage=guard)
        model.generate.assert_awaited_once()

    model = Item(generate=AsyncMock(return_value={"text": '{"charge":{"price":1},"prices":[null,1]}'}))
    result = await Agent(model).run("What price?", output=Bill)
    assert result.output.prices == [None, 1]

    class Guests(IntEnum):
        ONE = 1
        TWO = 2

    class Seat(BaseModel, frozen=True):
        number: int | bool

    @dataclass(frozen=True)
    class Place:
        number: int | bool

    class Booking(BaseModel):
        guests: Guests
        tier: Literal[1, 2]
        quantities: dict[int, int]
        options: frozenset[Literal[True, 1]] = frozenset()
        seats: set[tuple[str, int | bool]] = set()
        groups: set[frozenset[int | bool]] = set()
        reserved: set[Seat] = set()
        held: set[Place] = set()

    valid = {"guests": 1, "tier": 1, "quantities": {"1": 3, "2": 7}}
    for change in (
        {"guests": True},
        {"tier": True},
        {"quantities": {"1": 3, "01": 7}},
        {"options": [True, 1]},
        {"seats": [["A", True], ["A", 1]]},
        {"groups": [[True], [1]]},
        {"reserved": [{"number": True}, {"number": 1}]},
        {"held": [{"number": 1}, {"number": True}]},
    ):
        model = Item(generate=AsyncMock(return_value={"text": json.dumps({**valid, **change})}))
        with TestCase().assertRaises(AgentError):
            await Agent(model).run("Check booking", output=Booking, storage=guard)
    valid.update(seats=[["A", 1], ["A", 1]], groups=[[False], [1]])
    valid.update(reserved=[{"number": 1}, {"number": 1}], held=[{"number": True}, {"number": 2}])
    model = Item(generate=AsyncMock(return_value={"text": json.dumps(valid)}))
    checked = await Agent(model).run("Check booking", output=Booking)
    assert checked.output.guests is Guests.ONE and checked.output.quantities == {1: 3, 2: 7}
    assert checked.output.seats == {("A", 1)} and checked.output.groups == {frozenset([False]), frozenset([1])}
    assert checked.output.reserved == {Seat(number=1)} and checked.output.held == {Place(True), Place(2)}

    class Total(BaseModel):
        price: Annotated[float, AfterValidator(lambda _: float("nan"))]

    model = Item(generate=AsyncMock(return_value={"text": '{"price":10}'}))
    with TestCase().assertRaises(AgentError):
        await Agent(model).run("What price?", output=Total, storage=guard)
    model.generate.assert_awaited_once()


asyncio.run(invalid_results())


async def broken_validator():
    def validate(value):
        raise error("validator failed")

    @tool()
    def lookup(guests: Annotated[int, AfterValidator(validate)]) -> int:
        """Look up a table."""
        raise AssertionError("A failed validator must block dispatch")

    call = {"calls": [{"name": "lookup", "args": {"guests": 4}}]}
    for error in (TypeError, OverflowError):
        model = Item(generate=AsyncMock(side_effect=[call, {"text": "No tables"}]))
        with TestCase().assertRaisesRegex(error, "validator failed"):
            await Agent(model, tools=[lookup]).run("Table for four?")
        model.generate.assert_awaited_once()


asyncio.run(broken_validator())


async def changed_proposal():
    seen = []

    @tool()
    def lookup(ids: list[int | float]) -> int:
        """Look up the selected records."""
        seen.extend(ids)
        return len(ids)

    def generate(*args, history, **kwargs):
        if history:
            return {"text": "Done"}
        return {"calls": [{"name": "lookup", "args": {"ids": [item]}} for item in ids]}

    agent = Agent(Item(generate=generate), tools=[lookup])
    # Reject the entire batch before dispatch, even if the lossy call comes last.
    for ids in ([2**64], [2**64 + 1], [2**64 + 1, float(2**64)], [1, 2**64 + 1], [1, -(2**63) - 1]):
        with TestCase().assertRaises(AgentError) as error:
            await agent.run("Check these records")
        assert error.exception.reason == "error"
        assert not seen

    ids = [-(2**63), 2**64 - 1]
    await agent.run("Check these records")
    assert seen == ids

    @tool()
    def labels(names: dict[str, str]) -> int:
        """Look up records by name."""
        raise AssertionError("A non-string key must not become a name")

    model = Item(generate=AsyncMock(return_value={"calls": [{"name": "labels", "args": {"names": {1: "Alex"}}}]}))
    with TestCase().assertRaises(AgentError):
        await Agent(model, tools=[labels], limits={"max_steps": 1}).run("Look up these names")


asyncio.run(changed_proposal())


async def argument_boundaries():
    @tool()
    def amount(value: float) -> float:
        """Check the amount."""
        raise AssertionError("Non-finite value reached the tool")

    # A custom model can bypass the provider's JSON decoder.
    invalid = {"calls": [{"name": "amount", "args": {"value": "\ud800"}}]}
    model = Item(generate=AsyncMock(side_effect=[invalid, {"text": "Try again"}]))
    result = await Agent(model, tools=[amount]).run("Check the amount")
    assert result.output == "Try again" and model.generate.await_count == 2

    for literal in ("NaN", "Infinity", "-Infinity", "1e999", "-1e-999", '"\ud800"'):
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
        """Look up the value."""
        assert flag is True and type(nested[0]) is float and isinstance(token, Opaque) and keep == "yes"
        return 42

    def generate(*args, history, **kwargs):
        if history:
            return {"text": "42"}
        return {"calls": [{"name": "lookup", "args": {"flag": 1, "nested": [1], "token": 1, "keep": "yes"}}]}

    assert (await Agent(Item(generate=generate), tools=[lookup]).run("Lookup")).output == "42"


asyncio.run(transformed())
asyncio.run(argument_boundaries())


async def explicit_router():
    decisions = []

    def classify(question, *, tools, history, system):
        assert not tools and not history
        assert "Private rule" not in system
        decisions.append(question)
        return {"text": '{"tier":"advanced","confidence":1}'}, 2

    def reply(question, *, tools, history, system, files):
        assert "Private rule" in system and files[0]["data"] == b"photo"
        return {"text": "OK"}, 3

    model = Item(generate=reply)
    router = Item(generate=classify)
    other = Item(generate=AsyncMock())
    tiers = {"routine": other, "reasoning": other, "advanced": model}
    with TestCase().assertRaises(TypeError):
        Agent(model, router=router)
    with TestCase().assertRaises(TypeError):
        Agent(tiers, router=False)
    agent = Agent(tiers, router=router, tools=[tables])
    storage = memory_storage()
    thread_id = None
    for text in ("First question", "Second question"):
        result = await agent.run(
            text,
            instructions="Private rule",
            files=[{"media_type": "image/png", "data": b"photo"}],
            ephemeral={"screen": "private"},
            storage=storage,
            thread_id=thread_id,
        )
        assert result.output == "OK" and result.usage.requests == 2 and result.usage.total_tokens == 5
        thread_id = result.thread_id
    assert decisions == ["First question", "Second question"]
    other.generate.assert_not_called()


asyncio.run(explicit_router())


async def routing():
    classifications = iter(["advanced", "reasoning", "routine"])

    def classify(question, *, tools, history, **kwargs):
        assert not tools and not history
        return {"text": json.dumps({"tier": next(classifications), "confidence": 1})}, 3

    agent = Agent(
        {
            "routine": Item(generate=classify),
            "reasoning": Item(generate=lambda *a, **kw: {"text": "comparison"}),
            "advanced": Item(generate=lambda *a, **kw: {"text": "plan"}),
        }
    )
    storage = memory_storage()
    result = await agent.run("Plan a week", storage=storage)
    assert result.output == "plan"
    assert (await agent.run("Compare two menus", storage=storage, thread_id=result.thread_id)).output == "comparison"
    with TestCase().assertRaises(RuntimeError):
        await agent.run("Tables for four?", token_budget=3)
    assert next(classifications, None) is None


asyncio.run(routing())


async def routing_telemetry():
    entries = []

    class Record(logging.Handler):
        def emit(self, record):
            entries.append(record.agent_inside)

    logger = logging.Logger("routing", logging.DEBUG)
    logger.addHandler(Record())
    cases = json.loads(Path(__file__).with_name("routing.json").read_text())
    classifications = iter(case["response"] for case in cases)

    def classify(*args, **kwargs):
        return {"text": next(classifications)}

    reply = Item(generate=lambda *a, **kw: {"text": "OK"})
    agent = Agent(
        {k: reply for k in ("routine", "reasoning", "advanced")}, router=Item(generate=classify), logger=logger
    )
    for case in cases:
        assert (await agent.run("Question")).output == "OK"
        (event,) = [entry for entry in entries if entry["event"] == "routing"]
        assert {key: event.get(key) for key in ("classification", "tier", "confidence")} == case["expected"]
        (classification,) = [entry for entry in entries if entry.get("purpose") == "classify"]
        assert classification["event"] == "generate" and "tier" not in classification
        entries.clear()


asyncio.run(routing_telemetry())


async def routing_escalation_telemetry():
    entries = []

    class Record(logging.Handler):
        def emit(self, record):
            entries.append(record.agent_inside)

    logger = logging.Logger("routing-escalation", logging.DEBUG)
    logger.addHandler(Record())

    def classify(*args, **kwargs):
        if kwargs["system"].startswith("Classify the difficulty"):
            return {"text": '{"tier":"routine","confidence":1}'}
        return {"text": ""}

    reply = Item(generate=lambda *a, **kw: {"text": "OK"})
    agent = Agent({"routine": Item(generate=classify), "reasoning": reply, "advanced": reply}, logger=logger)
    assert (await agent.run("Question")).output == "OK"
    assert [
        {key: event.get(key) for key in ("purpose", "tier")} for event in entries if event["event"] == "generate"
    ] == [
        {"purpose": "classify", "tier": "routine"},
        {"purpose": None, "tier": "routine"},
        {"purpose": None, "tier": "reasoning"},
    ]


asyncio.run(routing_escalation_telemetry())


async def rejected_routing():
    def classify(**kwargs):
        message = Item(content='{"tier":"advanced","confidence":1}', tool_calls=[])
        choice = Item(message=message, finish_reason="tool_calls")
        return Item(choices=[choice], usage=Item(prompt_tokens=3, completion_tokens=1, total_tokens=4))

    unused = Item(generate=AsyncMock(side_effect=AssertionError("Unexpected tier")))
    reasoning = Item(generate=lambda *a, **kw: ({"text": "OK"}, 4))
    tiers = {"routine": unused, "reasoning": reasoning, "advanced": unused}
    result = await Agent(tiers, router=chat(classify, model="local")).run("Question")
    assert result.output == "OK" and result.usage.total_tokens == 8


asyncio.run(rejected_routing())


async def private_receipt():
    class Receipt(BaseModel):
        status: str = "completed"
        text: str = "Done"
        private: float = Field(default=float("nan"), exclude=True)

    def preview(*, context):
        return {"summary": "Reserve", "changes": {"guests": 2}, "revision": "v1"}

    writes = []

    @tool(id="reserve", preview=preview)
    def reserve() -> Receipt:
        """Reserve a table."""
        writes.append(2)
        return Receipt()

    storage = memory_storage()
    offer = await reserve(storage=storage)
    receipt = await reserve(action_id=offer.action_id, action="approve", storage=storage)
    assert receipt.status == "executed" and receipt.output == "Done"
    assert (await reserve.restore(offer.thread_id, storage=storage)).output == "Done"
    assert writes == [2]


asyncio.run(private_receipt())
