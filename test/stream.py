import asyncio
import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock

from agent_inside import Agent, AgentError, memory_storage, tool
from agent_inside._turn import Turn
from agent_inside.providers import chat, create_google, create_openai
from google.genai import types
from pydantic import BaseModel, Field


def _openai_chunk(*, content=None, tool_calls=None, finish_reason=None, total_tokens=None, response_id=None):
    delta = SimpleNamespace(content=content, tool_calls=tool_calls, refusal=None)
    choice = SimpleNamespace(delta=delta, finish_reason=finish_reason)
    usage = SimpleNamespace(total_tokens=total_tokens) if total_tokens is not None else None
    return SimpleNamespace(
        id=response_id, choices=[choice] if (content is not None or tool_calls or finish_reason) else [], usage=usage
    )


def _openai_tc(index, *, name=None, arguments=None):
    return SimpleNamespace(index=index, function=SimpleNamespace(name=name, arguments=arguments))


def _openai_reply(*, text=None, total_tokens=10, tool_calls=None, finish_reason="stop"):
    msg = SimpleNamespace(content=text, tool_calls=tool_calls, refusal=None)
    choice = SimpleNamespace(message=msg, finish_reason=finish_reason)
    return SimpleNamespace(choices=[choice], usage=SimpleNamespace(total_tokens=total_tokens))


async def _aiter(items):
    for item in items:
        yield item


def _scripted_openai(steps, *, on_call=None):
    queue = list(steps)

    async def create(**payload):
        if on_call:
            on_call(payload)
        next_item = queue.pop(0)
        if callable(next_item):
            return await next_item(payload)
        return next_item

    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    return create_openai(client)("gpt-test")


@tool()
def tables(guests: int, *, context=None) -> list[str]:
    """List open tables for the party size."""
    return ["19:00", "20:00"]


def _parse_sse(raw: bytes):
    frames = []
    for block in raw.decode().strip().split("\n\n"):
        if not block:
            continue
        event = None
        data = None
        for line in block.split("\n"):
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
        frames.append({"event": event, "data": data})
    return frames


async def _asgi_sse(agent, body, *, context=None, storage=None):
    raw = json.dumps(body).encode()
    sent_body = False
    status = None
    chunks = []

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": raw, "more_body": False}
        await asyncio.sleep(10)
        return {"type": "http.disconnect"}

    async def send(packet):
        nonlocal status
        if packet["type"] == "http.response.start":
            status = packet["status"]
        elif packet["type"] == "http.response.body":
            chunks.append(packet.get("body", b""))

    scope = {
        "type": "http",
        "method": "POST",
        "headers": [(b"content-type", b"application/json"), (b"accept", b"text/event-stream")],
    }
    await agent.handle(scope, receive, send, context=context, storage=storage)
    return status, _parse_sse(b"".join(chunks))


async def pending_reads(stream, count):
    reads = [asyncio.create_task(anext(stream, None)) for _ in range(count)]
    await asyncio.sleep(0)  # Let all reads begin before releasing the provider.
    assert not any(read.done() for read in reads)
    return reads


async def check_concurrent_reads():
    gate = asyncio.Event()

    async def greeting(_payload):
        await gate.wait()
        return _aiter([_openai_chunk(content="Hi", finish_reason="stop", total_tokens=7)])

    reply = Agent(_scripted_openai([greeting])).stream("Hello")
    assert await anext(reply.stream) == {"type": "progress", "stage": "generate"}
    cancelled, *reads = await pending_reads(reply.stream, 3)
    cancelled.cancel()
    gate.set()
    # A new reader must not take the text ahead of an already waiting reader.
    reads.append(asyncio.create_task(anext(reply.stream, None)))
    assert await asyncio.wait_for(asyncio.gather(*reads), timeout=3) == [{"type": "text", "text": "Hi"}, None, None]
    assert cancelled.cancelled()
    assert await anext(reply.stream, None) is None
    result = await reply.result
    assert result.output == "Hi" and result.usage.total_tokens == 7


def _gemini(parts=(), reason=None, **fields):
    candidates = [types.Candidate(content=types.Content(role="model", parts=list(parts)), finish_reason=reason)]
    return types.GenerateContentResponse(candidates=candidates, **fields)


def _gemini_model(chunks):
    async def generate_content(**_payload):
        return chunks

    async def generate_content_stream(**_payload):
        return _aiter(chunks)

    models = SimpleNamespace(generate_content=generate_content, generate_content_stream=generate_content_stream)
    return create_google(SimpleNamespace(models=models))("gemini-test")


async def check_oversized_tool_input():
    consumed, closed = [], []

    async def openai():
        try:
            yield _openai_chunk(tool_calls=[_openai_tc(0, name="tables", arguments='{"note":"')])
            for _ in range(256):
                consumed.append(1)
                yield _openai_chunk(tool_calls=[_openai_tc(0, arguments="x" * 1024)])
            yield _openai_chunk(finish_reason="length")
        finally:
            closed.append(1)

    async def gemini():
        try:
            yield _gemini([types.Part(function_call=types.FunctionCall(name="tables", will_continue=True))])
            for _ in range(256):
                consumed.append(1)
                fragment = types.PartialArg(json_path="$.note", string_value="x" * 1024, will_continue=True)
                call = types.FunctionCall(partial_args=[fragment], will_continue=True)
                yield _gemini([types.Part(function_call=call)])
        finally:
            closed.append(1)

    async def stream_gemini(**_payload):
        return gemini()

    google = create_google(SimpleNamespace(models=SimpleNamespace(generate_content_stream=stream_gemini)))
    for model in (_scripted_openai([openai() for _ in range(8)]), google("gemini-test")):
        consumed.clear()
        closed.clear()
        with TestCase().assertRaises(AgentError) as stopped:
            await Agent(model, tools=[tables]).stream("Tables?").result
        assert stopped.exception.reason == "limit" and len(consumed) == 16 and closed == [1]

    whole = types.FunctionCall(name="tables", args={"note": "x" * 17000})
    with TestCase().assertRaises(AgentError) as stopped:
        await (
            Agent(_gemini_model([_gemini([types.Part(function_call=whole)], "STOP")]), tools=[tables])
            .stream("Tables?")
            .result
        )
    assert stopped.exception.reason == "limit"


async def check_gemini_continuations():
    writes = []

    @tool()
    def reserve(request: dict, *, context=None) -> str:
        """Reserve tables."""
        writes.append(request)
        return "Reserved"

    def frame(reason=None, **call):
        return _gemini([types.Part(function_call=types.FunctionCall(**call))], reason)

    def arg(path, **value):
        return types.PartialArg(json_path="$.request" + path, **value)

    def note(value, more, path=".note"):
        return arg(path, string_value=value, will_continue=more)

    first = frame(name="reserve", id="c", will_continue=True)
    seats = [arg(".seats[0]", number_value=4), arg(".seats[1]", number_value=2)]
    head = frame(partial_args=[*seats, arg(".seats[]"), note("Near ", True)], will_continue=True)
    answer = _gemini([types.Part(text="Done")], "STOP")

    async def run(chunks):
        replies = iter([chunks, [answer]])

        async def stream(**_payload):
            return _aiter(next(replies))

        model = create_google(SimpleNamespace(models=SimpleNamespace(generate_content_stream=stream)))("gemini-test")
        return await Agent(model, tools=[reserve]).stream("Reserve").result

    for chunks, expected in (
        (
            [first, head, frame("STOP", partial_args=[note("the window", False)])],
            {"seats": [4, 2], "note": "Near the window"},
        ),
        ([first, head, frame("STOP", partial_args=[arg(".note")])], {"seats": [4, 2], "note": "Near "}),
        (
            [first, frame(partial_args=[arg(".rooms[0]{}"), arg(".rooms[1]{}")]), _gemini(reason="STOP")],
            {"rooms": [{}, {}]},
        ),
        (
            [frame("STOP", name="reserve", partial_args=[arg(".late", null_value="NULL_VALUE")])],
            {"late": None},
        ),
        (
            [first, frame(partial_args=[arg(".guests", number_value=4)], will_continue=True), frame("STOP")],
            {"guests": 4},
        ),
    ):
        writes.clear()
        assert (await run(chunks)).output == "Done"
        assert json.dumps(writes, sort_keys=True) == json.dumps([expected], sort_keys=True)

    writes.clear()
    split = frame(partial_args=[note("Near ", True)], will_continue=True)
    guests = frame("STOP", partial_args=[arg(".guests", number_value=4)])
    for chunks in (
        [first, frame("STOP", partial_args=[arg(".guests", number_value=4)], will_continue=True)],
        [first, _gemini(reason="STOP")],
        [guests],
        [first, split, frame("STOP")],
        [first, split, frame("STOP", id="c", partial_args=[arg(".guests", number_value=4)])],
        [first, frame("STOP", id="other", partial_args=[arg(".guests", number_value=4)])],
        [first, frame("STOP", partial_args=[arg(".guests", number_value=4, bool_value=False)])],
        [first, frame("STOP", partial_args=[arg(".seats[1]", number_value=4)])],
        [first, frame("STOP", partial_args=[arg(".seats[-1]", number_value=4)])],
        [first, frame("STOP", partial_args=[arg(".guests", number_value=4), arg(".guests", number_value=4)])],
        [first, frame("STOP", partial_args=[arg(".guests", number_value=4), arg(".guests[]")])],
        [first, frame("STOP", partial_args=[arg(".guests", number_value=4), arg(".guests.more", number_value=4)])],
        [first, frame("STOP", partial_args=[arg(".rooms[0]{}"), arg(".rooms[2]{}")])],
        [frame("STOP", name="reserve", args={"request": {}}, partial_args=[arg(".guests", number_value=4)])],
    ):
        with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model stream"):
            await run(chunks)
    assert not writes


async def check_gemini_unspecified_block_reason():
    feedback = types.GenerateContentResponsePromptFeedback(block_reason="BLOCKED_REASON_UNSPECIFIED")
    response = _gemini([types.Part(text="Hi")], "STOP", prompt_feedback=feedback)
    assert (await Agent(_gemini_model([response])).stream("Hello").result).output == "Hi"
    models = SimpleNamespace(generate_content=AsyncMock(return_value=response))
    assert (await Agent(create_google(SimpleNamespace(models=models))("gemini-test")).run("Hello")).output == "Hi"


async def check_tool_input_boundaries():
    limit = Turn.text_limit()
    spec = {"tables": {"description": "List tables", "inputSchema": {"type": "object"}}}
    observer = SimpleNamespace(on_tool=lambda name: None, on_reset=lambda: None)

    async def assemble(model):
        value, _ = await model.generate_stream("Tables?", tools=spec, system="", history=[], observer=observer)
        return value

    # The ID, name and arguments share one limit. Some compatible servers send numeric IDs.
    for call_id in ("call", 1234):
        for extra, overflow in ((0, False), (1, True)):
            size = limit - len(str(call_id)) - len("tables") + extra
            raw = json.dumps({"note": "x" * (size - 11)}, separators=(",", ":"))
            first = _openai_tc(0, name="tables", arguments=raw[:5])
            later = _openai_tc(0, arguments=raw[5:])
            first.id = later.id = call_id
            chunks = [_openai_chunk(tool_calls=[first]), _openai_chunk(tool_calls=[later], finish_reason="tool_calls")]
            value = await assemble(_scripted_openai([_aiter(chunks)]))
            assert (value == {"textOverflow": True}) is overflow, (call_id, extra)


async def check_gemini_call_order():
    spec = {"reserve": {"description": "Reserve", "inputSchema": {"type": "object"}}}
    observer = SimpleNamespace(on_tool=lambda name: None, on_reset=lambda: None)

    def frame(**call):
        return _gemini([types.Part(function_call=types.FunctionCall(**call))])

    def arg(path, **value):
        return types.PartialArg(json_path=path, **value)

    chunks = [
        frame(name="reserve", id="same", will_continue=True),
        frame(partial_args=[arg("$.rows[0][0]", string_value="a", will_continue=True)], will_continue=True),
        # A complete call may arrive while another is still open.
        frame(name="reserve", args={"first": True}),
        frame(partial_args=[], will_continue=True),
        frame(partial_args=[arg("$.rows.0.0", string_value="b")]),
        # A provider may reuse an ID once the earlier call is closed.
        frame(name="reserve", id="same", partial_args=[arg("$.ok", bool_value=False)]),
        frame(name="reserve", id="same", will_continue=True),
        frame(partial_args=[]),
        _gemini(reason="STOP"),
    ]
    value, _ = await _gemini_model(chunks).generate_stream(
        "Reserve", tools=spec, system="", history=[], observer=observer
    )
    assert [call["args"] for call in value["calls"]] == [
        {"first": True},
        {"rows": [["ab"]]},
        {"ok": False},
        {},
    ]


async def main():
    await check_tool_input_boundaries()
    await check_gemini_call_order()
    await check_oversized_tool_input()
    await check_gemini_continuations()
    await check_gemini_unspecified_block_reason()
    await check_concurrent_reads()

    # Include streaming options in the request limit, before attaching files.
    sent = []
    agent = Agent(_scripted_openai([_openai_reply(text="OK")] * 3, on_call=sent.append))
    await agent.stream("Hello", instructions="x").result
    size = len(json.dumps(sent[0], ensure_ascii=False, separators=(",", ":")).encode())
    rules = "x" * (65536 - size + 1)
    files = [{"media_type": "image/png", "data": bytes(65536)}]
    assert (await agent.stream("Hello", instructions=rules, files=files).result).output == "OK"
    with TestCase().assertRaises(AgentError) as stopped:
        await agent.stream("Hello", instructions=rules + "x").result
    assert stopped.exception.limit_reason == "request_size" and len(sent) == 2

    # 1. Live text streaming for stateless chat (OpenAI provider + include_usage)
    seen_payloads = []
    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="Tables open at "),
                    _openai_chunk(content="19:00 and 20:00.", finish_reason="stop"),
                    _openai_chunk(total_tokens=10),
                    SimpleNamespace(usage={}, choices=[]),
                    SimpleNamespace(usage=SimpleNamespace(total_tokens=None), choices=[]),
                ]
            )
        ],
        on_call=seen_payloads.append,
    )
    agent = Agent(model)
    reply = agent.stream("Any tables tonight?")
    # Reading the result first keeps the buffered events available in order.
    res = await reply.result
    events = [event async for event in reply.stream]
    assert res.status == "completed"
    assert res.output == "Tables open at 19:00 and 20:00."
    assert vars(res.usage) == {"requests": 1, "input_tokens": None, "output_tokens": None, "total_tokens": 10}
    assert seen_payloads[0]["stream"] is True
    assert seen_payloads[0]["stream_options"] == {"include_usage": True}
    assert events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Tables open at "},
        {"type": "text", "text": "19:00 and 20:00."},
    ]

    # 2. Tool selection progress + preamble reset + tool_calls chunk merging
    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="Let me check..."),
                    _openai_chunk(tool_calls=[_openai_tc(0, name="tables", arguments='{"gue')], response_id="a"),
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, arguments='sts":4}')], finish_reason="tool_calls", response_id="a"
                    ),
                    _openai_chunk(total_tokens=10),
                ]
            ),
            _aiter(
                [
                    _openai_chunk(content="19:00 "),
                    _openai_chunk(content="is open.", finish_reason="stop"),
                    _openai_chunk(total_tokens=10),
                ]
            ),
        ]
    )
    agent = Agent(model, tools=[tables], limits={"max_steps": 1})
    reply = agent.stream("Any table for 4?", context={"guest": "Ada"})
    events = [event async for event in reply.stream]
    res = await reply.result
    assert res.status == "completed"
    assert res.output == "19:00 is open."
    assert res.usage.requests == 2
    assert events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Let me check..."},
        {"type": "reset"},
        {"type": "progress", "stage": "tool", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "read", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "19:00 "},
        {"type": "text", "text": "is open."},
    ]

    # A bad argument must invalidate both responses without losing usage or resetting unseen text.
    for raw in ('{"guests":', '{"guests":NaN}'):
        reply = _openai_reply(total_tokens=7)
        reply.choices[0].finish_reason = "tool_calls"
        reply.choices[0].message.tool_calls = [_openai_tc(0, name="tables", arguments=raw)]
        chunks = [
            _openai_chunk(tool_calls=[_openai_tc(0, name="tables", arguments=raw[:5])]),
            _openai_chunk(tool_calls=[_openai_tc(0, arguments=raw[5:])], finish_reason="tool_calls", total_tokens=7),
        ]
        model = _scripted_openai([reply, _aiter(chunks)])
        spec = {"description": "List tables", "inputSchema": {"type": "object"}}
        options = dict(tools={"tables": spec}, system="", history=[])
        assert await model.generate("Tables?", **options) == (None, 7)
        events = []
        observer = SimpleNamespace(on_tool=events.append, on_reset=lambda: events.append("reset"))
        assert await model.generate_stream("Tables?", observer=observer, **options) == (None, 7)
        assert events == ["tables"]

    # 3. Turns with authorized actions buffer text and report tool selection and preview.
    def preview_book(guests: int, *, context):
        return {"summary": f"Book for {guests}", "changes": {"guests": guests}, "revision": "r1"}

    class Receipt(BaseModel):
        ledgerId: str = Field(description="Internal billing key", examples=["bill-42"])

    @tool(id="booking.create", preview=preview_book)
    def book(guests: int, *, context, revision: str, action_id: str) -> Receipt:
        """Create a booking."""
        return Receipt(ledgerId="bill-42")

    storage = memory_storage()
    model_a = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="We are open "),
                    _openai_chunk(content="until 22:00.", finish_reason="stop"),
                    _openai_chunk(total_tokens=10),
                ]
            ),
        ]
    )
    agent_a = Agent(model_a, tools=[book], version="1")
    reply_a = agent_a.stream("When do you close?", context={}, storage=storage)
    events_a = [event async for event in reply_a.stream]
    res_a = await reply_a.result
    assert res_a.status == "completed"
    assert res_a.output == "We are open until 22:00."
    assert events_a == [
        {"type": "progress", "stage": "generate"},
    ]

    padded = _scripted_openai(
        [_aiter([_openai_chunk(content=" " * 17000), _openai_chunk(content="Later", finish_reason="stop")])]
    )
    oversized = Agent(padded, tools=[book], version="1").stream("Hours?", storage=storage)
    try:
        await oversized.result
        raise AssertionError("Expected limit")
    except AgentError as err:
        assert err.reason == "limit"

    requests = []
    model_b = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="Checking..." * 2000),
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, name="book", arguments='{"guests":4}')], finish_reason="tool_calls"
                    ),
                    _openai_chunk(total_tokens=10),
                ]
            ),
        ],
        on_call=requests.append,
    )
    agent_b = Agent(model_b, tools=[book], version="1")
    reply_b = agent_b.stream("Book a table for 4", context={}, storage=storage)
    events_b = [event async for event in reply_b.stream]
    res_b = await reply_b.result
    assert res_b.status == "pending"
    spec = requests[0]["tools"][0]["function"]
    assert "Create a booking" in spec["description"]
    assert "guests" in spec["parameters"]["properties"]
    assert all(value not in json.dumps(requests) for value in ("ledgerId", "Internal billing key", "bill-42"))
    assert events_b == [
        {"type": "progress", "stage": "generate"},
        {"type": "progress", "stage": "tool", "description": "Create a booking."},
        {"type": "progress", "stage": "preview", "description": "Create a booking."},
    ]

    # 4. Structured output never streams text
    class Count(BaseModel):
        count: int

    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content=" " * 17000 + '{"count":2}', finish_reason="stop"),
                    _openai_chunk(total_tokens=6),
                ]
            )
        ]
    )
    agent = Agent(model)
    reply = agent.stream("Count", output=Count)
    events = [event async for event in reply.stream]
    res = await reply.result
    assert res.status == "completed"
    assert res.output == Count(count=2)
    assert events == [{"type": "progress", "stage": "generate"}]

    # 4b. Attachment answers buffer until the provider finish is authoritative
    file_model = _scripted_openai([_aiter([_openai_chunk(content="A menu match.", finish_reason="stop")])])
    file_reply = Agent(file_model).stream("Which dish matches?", files=[{"media_type": "image/jpeg", "data": b"1"}])
    file_events = [event async for event in file_reply.stream]
    file_res = await file_reply.result
    assert file_res.output == "A menu match."
    assert file_events == [{"type": "progress", "stage": "generate"}]

    # 4c. Successful provider streams are closed explicitly
    class TrackedStream:
        def __init__(self):
            self.chunks = iter([_openai_chunk(content="Done", finish_reason="stop")])
            self.closed = False

        def __aiter__(self):
            return self

        async def __anext__(self):
            try:
                return next(self.chunks)
            except StopIteration:
                raise StopAsyncIteration

        async def aclose(self):
            self.closed = True

    tracked = TrackedStream()
    tracked_reply = Agent(_scripted_openai([tracked])).stream("Hello")
    assert (await tracked_reply.result).output == "Done"
    assert tracked.closed

    # 4d. Cancelling while a successful provider stream closes still cancels the turn
    class SlowCloseStream(TrackedStream):
        def __init__(self):
            super().__init__()
            self.close_started = asyncio.Event()

        async def aclose(self):
            self.close_started.set()
            await asyncio.Event().wait()

    slow_close = SlowCloseStream()
    slow_reply = Agent(_scripted_openai([slow_close])).stream("Hello")
    await asyncio.wait_for(slow_close.close_started.wait(), timeout=3)
    await slow_reply.close()
    try:
        await slow_reply.result
        raise AssertionError("Expected cancellation")
    except asyncio.CancelledError:
        pass

    # 5. Custom models use generate even if they have an unrelated generate_stream.
    class BufferedModel:
        async def generate(self, question, *, tools, system, history, output=None, files=()):
            return {"text": "Buffered reply"}, 5

        def generate_stream(self, question, **kwargs):
            raise AssertionError("Unexpected call to a custom model's generate_stream")

    agent = Agent(BufferedModel())
    reply = agent.stream("Hi")
    events = [event async for event in reply.stream]
    res = await reply.result
    assert res.status == "completed"
    assert res.output == "Buffered reply"
    assert res.usage.requests == 1 and res.usage.total_tokens == 5
    assert events == [{"type": "progress", "stage": "generate"}]

    async def non_stream_create(**payload):
        return _openai_reply(text="Fallback chat")

    agent = Agent(chat(non_stream_create, model="m"))
    reply = agent.stream("Hi")
    events = [event async for event in reply.stream]
    res = await reply.result
    assert res.status == "completed"
    assert res.output == "Fallback chat"
    assert events == [{"type": "progress", "stage": "generate"}]

    # 6. 16 KiB limit stop emits reset and raises AgentError('limit')
    big = "a" * (9 * 1024)
    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content=big),
                    _openai_chunk(content=big, finish_reason="stop"),
                ]
            )
        ]
    )
    agent = Agent(model)
    reply = agent.stream("Write a lot")
    events = [event async for event in reply.stream]
    try:
        await reply.result
        raise AssertionError("Expected AgentError")
    except AgentError as err:
        assert err.reason == "limit"
    assert events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": big},
        {"type": "reset"},
    ]

    async def oversized_attachment():
        yield _openai_chunk(content=big)
        yield _openai_chunk(content=big)
        raise AssertionError("Kept reading an oversized answer")

    model = _scripted_openai([oversized_attachment()])
    reply = Agent(model).stream("Describe", files=[{"media_type": "image/jpeg", "data": b"x"}])
    try:
        await reply.result
        raise AssertionError("Expected limit")
    except AgentError as err:
        assert err.reason == "limit"
    assert [event async for event in reply.stream] == [{"type": "progress", "stage": "generate"}]

    # 7. ASGI SSE emits progress, text, reset, result
    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="Checking..."),
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, name="tables", arguments='{"guests":2}')], finish_reason="tool_calls"
                    ),
                    _openai_chunk(total_tokens=6),
                ]
            ),
            _aiter(
                [
                    _openai_chunk(content="20:00 open.", finish_reason="stop"),
                    _openai_chunk(total_tokens=6),
                ]
            ),
        ]
    )
    agent = Agent(model, tools=[tables])
    status, frames = await _asgi_sse(agent, {"question": "Table for 2?"}, context={"guest": "Ada"})
    assert status == 200
    assert frames == [
        {"event": "progress", "data": {"stage": "generate"}},
        {"event": "text", "data": "Checking..."},
        {"event": "reset", "data": None},
        {"event": "progress", "data": {"stage": "tool", "description": "List open tables for the party size."}},
        {"event": "progress", "data": {"stage": "read", "description": "List open tables for the party size."}},
        {"event": "progress", "data": {"stage": "generate"}},
        {"event": "text", "data": "20:00 open."},
        {"event": "result", "data": {"status": "completed", "output": "20:00 open."}},
    ]

    # 8. Early break + close cancels in-flight stream
    cancelled = False

    async def slow_stream(_payload):
        nonlocal cancelled
        try:
            yield _openai_chunk(content="Partial")
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            cancelled = True
            raise

    class TrackingStorage:
        def __init__(self):
            self.inner = memory_storage()
            self.saves = 0

        async def load(self, key):
            return await self.inner.load(key)

        async def save(self, key, thread, added):
            self.saves += 1
            return await self.inner.save(key, thread, added)

    model = _scripted_openai([lambda p: asyncio.sleep(0, result=slow_stream(p))])
    agent = Agent(model)
    abort_storage = TrackingStorage()
    reply = agent.stream("Hello", storage=abort_storage)
    received = []
    try:
        async for event in reply.stream:
            received.append(event)
            if event["type"] == "text":
                break
    finally:
        await reply.close()
    try:
        await reply.result
        raise AssertionError("Expected cancellation")
    except asyncio.CancelledError:
        pass
    assert cancelled is True
    assert abort_storage.saves == 0
    assert received == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Partial"},
    ]

    class HangingModel:
        def __init__(self):
            self.started = asyncio.Event()
            self.cleanup_started = asyncio.Event()
            self.release_cleanup = asyncio.Event()

        async def generate(self, question, *, tools, system, history, output=None, files=()):
            self.started.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                self.cleanup_started.set()
                await self.release_cleanup.wait()
                raise

    hanging_model = HangingModel()
    hanging_reply = Agent(hanging_model).stream("Hello")
    await asyncio.wait_for(hanging_model.started.wait(), timeout=3)
    assert (await anext(hanging_reply.stream))["type"] == "progress"
    closing_reads = await pending_reads(hanging_reply.stream, 2)
    hanging_close = asyncio.create_task(hanging_reply.close())
    await asyncio.wait_for(hanging_model.cleanup_started.wait(), timeout=3)
    hanging_close.cancel()
    try:
        await hanging_close
        raise AssertionError("Expected close cancellation")
    except asyncio.CancelledError:
        pass
    hanging_model.release_cleanup.set()
    assert await asyncio.wait_for(asyncio.gather(*closing_reads), timeout=3) == [None, None]
    try:
        await hanging_reply.result
        raise AssertionError("Expected cancellation")
    except asyncio.CancelledError:
        pass

    # Closing before the first iteration cancels the turn deterministically.
    pre_model = _scripted_openai([lambda p: asyncio.sleep(0, result=slow_stream(p))])
    pre_storage = TrackingStorage()
    pre_reply = Agent(pre_model).stream("Hello", storage=pre_storage)
    await pre_reply.close()
    try:
        await pre_reply.result
        raise AssertionError("Expected cancellation")
    except asyncio.CancelledError:
        pass
    assert pre_storage.saves == 0

    # Cancellation before the producer starts must still terminate iteration.
    early = Agent(pre_model).stream("Hello")
    try:
        await asyncio.wait_for(early.result, timeout=0)
        raise AssertionError("Expected timeout")
    except TimeoutError:
        pass
    assert await asyncio.wait_for(anext(early.stream, None), timeout=1) is None

    # An interrupted generation must never save a partial answer or dispatch a write.
    for reason, tail in [(None, ""), ("tool_calls", ""), ("tool_calls", "x" * 17000)]:
        store = TrackingStorage()
        chunks = [_openai_chunk(content="Partial"), _openai_chunk(content=tail, finish_reason=reason)]
        reply = Agent(_scripted_openai([_aiter(chunks)]), tools=[tables]).stream("Table for 4?", storage=store)
        events = [ev async for ev in reply.stream]
        try:
            await reply.result
            raise AssertionError("Accepted an incomplete answer")
        except RuntimeError as exc:
            assert "Incomplete model stream" in str(exc)
        assert events[-1] == {"type": "reset"}
        assert store.saves == 0

    writes = 0

    @tool(id="booking.create", preview=preview_book)
    def reserve(guests: int = 2) -> int:
        """Book a table."""
        nonlocal writes
        writes += 1
        return writes

    call = _openai_chunk(tool_calls=[_openai_tc(0, name="reserve", arguments='{"guests":4}')], response_id="a")
    call.choices[0].index = 0
    stop = _openai_chunk(finish_reason="stop")
    finish = _openai_chunk(finish_reason="tool_calls")
    other = _openai_chunk(finish_reason="tool_calls")
    other.choices[0].index = 1
    both = SimpleNamespace(choices=finish.choices + other.choices)
    first = _openai_tc(0, name="reserve", arguments='{"guests":')
    first.id = "a"
    last = _openai_tc(0, arguments="4}")
    last.id = "b"
    legacy = SimpleNamespace(name="reserve", arguments='{"guests":2}')
    old_call = _openai_chunk(content="")
    old_call.choices[0].delta.function_call = legacy
    for chunks in (
        [call],
        [call, old_call, finish],
        [old_call, call, finish],
        [old_call, _openai_chunk(content="Reserved", finish_reason="stop")],
        [call, stop, finish],
        [finish, call],
        [call, finish, call],
        [call, other],
        [call, both],
        [call, _openai_chunk(finish_reason="tool_calls", response_id="b")],
        [
            _openai_chunk(tool_calls=[first], response_id="a"),
            _openai_chunk(tool_calls=[_openai_tc(0, arguments="4}")], response_id="b"),
            finish,
        ],
        [_openai_chunk(tool_calls=[first]), _openai_chunk(tool_calls=[last]), finish],
        [_openai_chunk(tool_calls=[first]), _openai_chunk(tool_calls=[_openai_tc(False, arguments="4}")]), finish],
    ):
        store = TrackingStorage()
        agent = Agent(_scripted_openai([_aiter(chunks)]), tools=[reserve], version="1")
        with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model stream"):
            await agent.stream("Book a table for 4", storage=store, preview=False).result
        assert store.saves == writes == 0

    complete = _openai_reply(tool_calls=call.choices[0].delta.tool_calls, finish_reason="tool_calls")
    complete.choices[0].index = 1
    mixed = _openai_reply(tool_calls=call.choices[0].delta.tool_calls, finish_reason="tool_calls")
    mixed.choices[0].message.function_call = legacy

    class Choice(BaseModel):
        message: object
        finish_reason: str | None = None

    omitted = SimpleNamespace(choices=[Choice(message=complete.choices[0].message)])
    agent = Agent(_scripted_openai([omitted]), tools=[reserve], version="1")
    offer = await agent.run("Book a table for 4", storage=memory_storage())
    assert offer.status == "pending" and offer.changes == {"guests": 4} and writes == 0

    for choices in [
        complete.choices,
        _openai_reply(text="Partial").choices + complete.choices,
        mixed.choices,
        [Choice(message=SimpleNamespace(content="Reserved", function_call=legacy), finish_reason="stop")],
        [Choice(message=complete.choices[0].message, finish_reason=None)],
    ]:
        store = TrackingStorage()
        agent = Agent(_scripted_openai([SimpleNamespace(choices=choices)]), tools=[reserve], version="1")
        with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model response"):
            await agent.run("Book a table for 4", storage=store, preview=False)
        assert store.saves == writes == 0

    # A contradictory completion must not become a saved answer or an immediate write.
    modern = call.choices[0].delta.tool_calls
    for reason, calls in (("tool_calls", None), ("stop", modern), ("function_call", modern)):
        complete = _openai_reply(text="Partial", tool_calls=calls, finish_reason=reason)
        chunk = _openai_chunk(content="Partial", tool_calls=calls, finish_reason=reason)
        for streaming, step in [(False, complete), (True, complete), (True, _aiter([chunk]))]:
            store = TrackingStorage()
            agent = Agent(_scripted_openai([step]), tools=[reserve], version="1")
            with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model"):
                if streaming:
                    await agent.stream("Book a table for 4", storage=store, preview=False).result
                else:
                    await agent.run("Book a table for 4", storage=store, preview=False)
            assert store.saves == writes == 0

    # Classification is internal. Show only the actual generation.
    model = _scripted_openai(
        [
            _openai_reply(text='{"tier":"routine","confidence":0.9}'),
            _aiter([_openai_chunk(content="Hello", finish_reason="stop")]),
        ]
    )
    reply = Agent({tier: model for tier in ("routine", "reasoning", "advanced")}).stream("Hi")
    assert [event async for event in reply.stream] == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Hello"},
    ]
    assert (await reply.result).output == "Hello"

    # 8b. Split tool name and index=None still resolve authorized tool description, and unauthorized tool does not leak
    split_model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(content="Checking..."),
                    _openai_chunk(tool_calls=[_openai_tc(None, name="tab", arguments="")]),
                    _openai_chunk(
                        tool_calls=[_openai_tc(None, name="les", arguments='{"guests":2}')], finish_reason="tool_calls"
                    ),
                ]
            ),
            _aiter([_openai_chunk(content="19:00 open.", finish_reason="stop")]),
        ]
    )
    split_reply = Agent(split_model, tools=[tables]).stream("Any tables?")
    split_events = [event async for event in split_reply.stream]
    split_res = await split_reply.result
    assert split_res.status == "completed"
    assert split_res.output == "19:00 open."
    assert split_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Checking..."},
        {"type": "reset"},
        {"type": "progress", "stage": "tool", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "read", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "19:00 open."},
    ]

    @tool(enabled=lambda _ctx: False)
    def secret_tool() -> dict[str, bool]:
        """Secret admin tool."""
        return {"ok": True}

    unauth_model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, name="secret_tool", arguments="{}")], finish_reason="tool_calls"
                    )
                ]
            ),
            _aiter([_openai_chunk(content="Not allowed.", finish_reason="stop")]),
        ]
    )
    unauth_reply = Agent(unauth_model, tools=[secret_tool]).stream("Run secret")
    unauth_events = [event async for event in unauth_reply.stream]
    unauth_res = await unauth_reply.result
    assert unauth_res.status == "completed"
    assert unauth_res.output == "Not allowed."
    assert unauth_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "progress", "stage": "tool"},
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Not allowed."},
    ]

    ws_model = _scripted_openai(
        [
            _aiter([_openai_chunk(content="   ", finish_reason="stop")]),
            _aiter([_openai_chunk(content="Recovered.", finish_reason="stop")]),
        ]
    )
    ws_reply = Agent(ws_model).stream("Hello")
    ws_events = [event async for event in ws_reply.stream]
    ws_res = await ws_reply.result
    assert ws_res.status == "completed"
    assert ws_res.output == "Recovered."
    assert ws_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "   "},
        {"type": "reset"},
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Recovered."},
    ]

    # 8c. Mid-stream provider error resets streamed text, raises, and does not persist
    fail = asyncio.Event()

    async def failing_stream(_payload):
        yield _openai_chunk(content="Partial")
        await fail.wait()
        raise RuntimeError("stream boom")

    err_storage = TrackingStorage()
    err_model = _scripted_openai([lambda p: asyncio.sleep(0, result=failing_stream(p))])
    err_reply = Agent(err_model).stream("Hello", storage=err_storage)
    async with asyncio.timeout(3):
        err_events = [await anext(err_reply.stream), await anext(err_reply.stream)]
    error_reads = await pending_reads(err_reply.stream, 3)
    fail.set()
    err_events.extend(await asyncio.wait_for(asyncio.gather(*error_reads), timeout=3))
    try:
        await err_reply.result
        raise AssertionError("Expected RuntimeError")
    except RuntimeError as exc:
        assert "stream boom" in str(exc)
    assert err_storage.saves == 0
    assert err_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Partial"},
        {"type": "reset"},
        None,
        None,
    ]

    # 8d. Access revocation during provider streaming gates descriptions and text disclosure
    @tool(enabled=lambda context: context["allowed"])
    def gated_tables(guests: int) -> list[str]:
        """List open tables for the party size."""
        return ["19:00"]

    # A saved turn is bound to the exact tool set, even when access expands.
    expanded = {"allowed": False}

    async def expand_access():
        expanded["allowed"] = True
        yield _openai_chunk(content="Unconfirmed", finish_reason="stop")

    changed = Agent(_scripted_openai([expand_access()]), tools=[gated_tables]).stream(
        "Any tables?", context=expanded, storage=memory_storage()
    )
    try:
        await changed.result
        raise AssertionError("Expected access denial")
    except PermissionError as exc:
        assert "Access denied" in str(exc)
    assert [event async for event in changed.stream] == [{"type": "progress", "stage": "generate"}]

    access = {"allowed": True}

    async def revoke_tool_stream(_payload):
        access["allowed"] = False
        yield _openai_chunk(
            tool_calls=[_openai_tc(0, name="gated_tables", arguments='{"guests":2}')], finish_reason="tool_calls"
        )

    revoke_model = _scripted_openai([lambda p: asyncio.sleep(0, result=revoke_tool_stream(p))])
    revoked = Agent(revoke_model, tools=[gated_tables]).stream("Table for 2?", context=access)
    revoked_events = [event async for event in revoked.stream]
    try:
        await revoked.result
        raise AssertionError("Expected access denial")
    except PermissionError as exc:
        assert "Access denied" in str(exc)
    assert revoked_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "progress", "stage": "tool"},
    ]

    text_access = {"allowed": True}

    async def revoke_text_stream(_payload):
        text_access["allowed"] = False
        yield _openai_chunk(content="19:00 open.", finish_reason="stop")

    revoke_text_model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, name="gated_tables", arguments='{"guests":2}')],
                        finish_reason="tool_calls",
                    )
                ]
            ),
            lambda p: asyncio.sleep(0, result=revoke_text_stream(p)),
        ]
    )
    text_reply = Agent(revoke_text_model, tools=[gated_tables]).stream("Table for 2?", context=text_access)
    text_events = [event async for event in text_reply.stream]
    try:
        await text_reply.result
        raise AssertionError("Expected access denial")
    except PermissionError as exc:
        assert "Access denied" in str(exc)
    assert text_events == [
        {"type": "progress", "stage": "generate"},
        {"type": "progress", "stage": "tool", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "read", "description": "List open tables for the party size."},
        {"type": "progress", "stage": "generate"},
    ]

    # 9. Missing usage with token_budget stops with token_budget
    model = _scripted_openai(
        [
            _aiter(
                [
                    _openai_chunk(
                        tool_calls=[_openai_tc(0, name="tables", arguments='{"guests":2}')], finish_reason="tool_calls"
                    ),
                ]
            )
        ]
    )
    agent = Agent(model, tools=[tables])
    reply = agent.stream("Table for 2?", context={"guest": "Ada"}, token_budget=1000)
    _ = [event async for event in reply.stream]
    try:
        await reply.result
        raise AssertionError("Expected AgentError")
    except AgentError as err:
        assert err.reason == "limit"
        assert err.limit_reason == "token_budget"

    # 10. Gemini provider streaming excludes thought parts and streams text
    def _gemini_chunk(parts, *, finish_reason=None, total_tokens=None, response_id=None):
        cand = SimpleNamespace(content=SimpleNamespace(parts=parts), finish_reason=finish_reason)
        usage = SimpleNamespace(total_token_count=total_tokens) if total_tokens is not None else None
        return SimpleNamespace(candidates=[cand], prompt_feedback=None, usage_metadata=usage, response_id=response_id)

    async def generate_content_stream(**payload):
        return _aiter(
            [
                _gemini_chunk([SimpleNamespace(thought=True, text="secret reasoning", function_call=None)]),
                _gemini_chunk([SimpleNamespace(thought=False, text="Hello ", function_call=None)]),
                _gemini_chunk(
                    [SimpleNamespace(thought=False, text="world!", function_call=None)],
                    finish_reason="STOP",
                    total_tokens=8,
                ),
                SimpleNamespace(usage_metadata={}, candidates=[]),
                SimpleNamespace(usage_metadata=SimpleNamespace(total_token_count=None), candidates=[]),
            ]
        )

    google_client = SimpleNamespace(models=SimpleNamespace(generate_content_stream=generate_content_stream))
    g_agent = Agent(create_google(google_client)("gemini-test"))
    reply = g_agent.stream("Greet me")
    events = []
    iterator = aiter(reply.stream)
    while (event := await anext(iterator, None)) is not None:
        events.append(event)
    # Read the final usage only after the consumer has exhausted the stream.
    result = await reply.result
    assert result.status == "completed"
    assert result.output == "Hello world!"
    assert vars(result.usage) == {"requests": 1, "input_tokens": None, "output_tokens": None, "total_tokens": 8}
    assert events == [
        {"type": "progress", "stage": "generate"},
        {"type": "text", "text": "Hello "},
        {"type": "text", "text": "world!"},
    ]

    def booking_part(args=None, **fields):
        return SimpleNamespace(function_call=SimpleNamespace(name="reserve", args=args, **fields), thought=False)

    part = booking_part({"guests": 4})
    booking = _gemini_chunk([part], finish_reason="STOP")
    partial = _gemini_chunk([part], response_id="a")
    partial.candidates[0].index = 0
    other = _gemini_chunk([], finish_reason="STOP")
    other.candidates[0].index = 1
    extra = SimpleNamespace(candidates=booking.candidates * 2, prompt_feedback=None)
    fragment = booking_part(partial_args=[{"json_path": "$.guests", "number_value": 4}])
    partial_args = _gemini_chunk([fragment], finish_reason="STOP")
    unfinished = _gemini_chunk([booking_part(will_continue=True)], finish_reason="STOP")

    async def late_call(**payload):
        return _aiter(chunks)

    google_client.models.generate_content_stream = late_call
    agent = Agent(create_google(google_client)("gemini-test"), tools=[reserve], version="1")
    for chunks in (
        [_gemini_chunk([], finish_reason="STOP"), booking],
        [booking, extra],
        [extra, booking],
        [partial, other],
        [partial, _gemini_chunk([], finish_reason="STOP", response_id="b")],
        [partial_args],
        [unfinished],
    ):
        store = TrackingStorage()
        with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model stream"):
            await agent.stream("Book a table for 4", storage=store, preview=False).result
        assert store.saves == writes == 0

    async def generate_content(**payload):
        return response

    google_client.models.generate_content = generate_content
    wrong = _gemini_chunk([part], finish_reason="STOP")
    wrong.candidates[0].index = 1
    for response in (wrong, extra, partial_args, unfinished):
        store = TrackingStorage()
        with TestCase().assertRaisesRegex(RuntimeError, "Incomplete model response"):
            await agent.run("Book a table for 4", storage=store, preview=False)
        assert store.saves == writes == 0

    # An omitted argument in a complete call can still use the declared default.
    chunks = [
        _gemini_chunk([booking_part()], response_id="a"),
        _gemini_chunk([], finish_reason="STOP", response_id="a"),
    ]
    offer = await agent.stream("Book a table for 2", storage=memory_storage()).result
    assert offer.status == "pending" and offer.changes == {"guests": 2} and writes == 0

    async def truncated(**payload):
        return _aiter([_gemini_chunk([SimpleNamespace(thought=False, text="Partial", function_call=None)])])

    google_client.models.generate_content_stream = truncated
    status, frames = await _asgi_sse(g_agent, {"question": "Hello"})
    assert status == 200
    assert [frame["event"] for frame in frames] == ["progress", "text", "reset", "error"]

    print("Python streaming tests passed")


asyncio.run(main())
