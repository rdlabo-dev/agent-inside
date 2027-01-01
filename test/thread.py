import asyncio
import json
import logging
import re
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, Any
from unittest import TestCase
from unittest.mock import AsyncMock, patch

from agent_inside import Agent, AgentError, AgentHooks, AgentPlugin, memory_storage, tool
from agent_inside._limits import Limit
from agent_inside.providers import chat, create_google
from agent_inside.redis import redis_storage
from pydantic import AfterValidator, TypeAdapter


async def create(*, model, messages):
    history = [m["content"] for m in messages[1:-1]]
    reply = SimpleNamespace(content="/".join(history) if history else "How many guests?", tool_calls=[])
    return SimpleNamespace(choices=[SimpleNamespace(message=reply)])


async def check_compression():
    prompts = []
    notes = {"summary": "Terrace declined", "goals": [{"goal": "Dinner", "constraints": ["four guests"]}]}

    async def reply(*, model, messages):
        prompts.append(messages)
        text = json.dumps(notes) if messages[-1]["content"].startswith("{") else "OK"
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text, tool_calls=[]))])

    entries = []

    class Record(logging.Handler):
        def emit(self, record):
            entries.append(record.agent_inside)

    logger = logging.Logger("compression", logging.DEBUG)
    logger.addHandler(Record())
    generations = []

    def before_generate(ctx):
        generations.append((ctx.question, ctx.step))

    inspect = AgentPlugin(id="inspect", hooks=AgentHooks(before_generate=before_generate))
    agent = Agent(chat(reply, model="offline"), logger=logger, plugins=[inspect])
    storage = memory_storage()
    thread_id = None
    for i in range(41):
        result = await agent.run(
            f"Topic {i}".ljust(335, "."), thread_id=thread_id, storage=storage, ephemeral={"view": "private screen"}
        )
        thread_id = result.thread_id
        assert result.output == "OK"
    saved = await agent.restore(thread_id, storage=storage)
    assert len(prompts) == 41 and len(saved.history) == 80
    assert saved.history[0]["content"] == "Topic 1".ljust(335, ".") and "Terrace" not in str(saved.history)
    await agent.run("Change dinner to three", thread_id=thread_id, storage=storage)
    # No plugin callback for restore or compression. Each new turn starts at zero.
    assert len(generations) == 42 and generations[-1] == ("Change dinner to three", 0)
    assert all(not step and "private screen" not in question for question, step in generations)
    assert len(prompts[-2]) == 2
    assert "private screen" not in str(prompts[-2])
    assert json.loads(prompts[-2][-1]["content"])["dialogue"][0] == ["Topic 0".ljust(335, "."), "OK"]
    row = await storage.load(thread_id)
    assert row["messages"][-1]["message_id"] == 84 and row["version"] == 42
    assert "compressionJson" not in row
    assert row["compression"] == {"message_id": 42, "version": 1, **notes}
    assert [event["compressionOutcome"] for event in entries if event["event"] == "compression"] == ["accepted"]
    assert any(event["event"] == "generate" and event.get("purpose") == "compress" for event in entries)
    assert row["messages"][0]["message_id"] == 43
    assert (await agent.restore(thread_id, storage=storage)).history[0]["content"] == "Topic 21".ljust(335, ".")
    assert len(prompts) == 43 and json.loads(prompts[-1][2]["content"]) == notes
    assert prompts[-1][-1]["content"] == "Change dinner to three"

    # Legacy, incomplete and future notes never block recovery of the retained originals.
    expected = await agent.restore(thread_id, storage=storage)
    supported = dict(row["compression"])
    legacy = dict(supported)
    del legacy["version"]
    future = {**supported, "version": 2}
    incomplete = dict(supported)
    del incomplete["goals"]
    null_version = {**supported, "version": None}
    for compression, included in (
        (supported, True),
        (legacy, True),
        (future, False),
        (json.dumps({"messageId": 42, "version": 1, **notes}), False),
        ({**supported, "version": 0}, False),
        (null_version, False),
        (incomplete, False),
    ):
        damaged_row = {**row, "compression": compression}
        writes = []

        async def save(key, thread, added):
            writes.append(thread)
            return True

        damaged = SimpleNamespace(load=AsyncMock(return_value=damaged_row), save=save)
        assert await agent.restore(thread_id, storage=damaged) == expected
        assert (await agent.run("Check", thread_id=thread_id, storage=damaged)).output == "OK"
        assert ("Terrace" in str(prompts[-1])) is included
        if included:
            assert writes[-1]["compression"]["message_id"] == row["compression"]["message_id"]
        else:
            assert writes[-1].get("compression") is None

    # Format v1 is closed. Additive fields belong in a future format, not in rollback-safe notes.
    for extension in ({"huge": 10**20}, {"huge": 10**400}, {"fraction": 0.1}, {"kept": True}):
        compression = {**row["compression"], **extension}
        damaged_row = {**row, "compression": compression}
        writes = []

        async def save_extension(key, thread, added):
            writes.append(thread)
            return True

        damaged = SimpleNamespace(load=AsyncMock(return_value=damaged_row), save=save_extension)
        assert (await agent.run("Check", thread_id=thread_id, storage=damaged)).output == "OK"
        assert writes[-1].get("compression") is None
        assert "Terrace" not in str(prompts[-1])

    # Malformed optional metadata must not block recovery of the retained originals.
    deep = {"nested": []}
    node = deep["nested"]
    for _ in range(130):
        node.append([])
        node = node[0]
    cyclic = {"kept": True}
    cyclic["self"] = cyclic
    for extra in (float("nan"), "\ud800", deep, cyclic):
        compression = {**row["compression"], "future": extra}
        damaged_row = {**row, "compression": compression}
        damaged = SimpleNamespace(load=AsyncMock(return_value=damaged_row), save=AsyncMock(return_value=True))
        assert (await agent.run("Check", thread_id=thread_id, storage=damaged)).output == "OK"
        assert "Terrace" not in str(prompts[-1])

    # Cancellation during compression leaves the answer intact.
    started = asyncio.Event()

    async def wait_for_cancel(*, model, messages):
        if messages[-1]["content"].startswith("{"):
            started.set()
            await asyncio.Event().wait()
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Saved", tool_calls=[]))])

    interrupted = Agent(chat(wait_for_cancel, model="offline"))
    first = await interrupted.run("a" * 9000, storage=storage)
    await interrupted.run("b" * 9000, thread_id=first.thread_id, storage=storage)
    task = asyncio.create_task(interrupted.run("next", thread_id=first.thread_id, storage=storage))
    await asyncio.wait_for(started.wait(), timeout=3)
    task.cancel()
    with TestCase().assertRaises(asyncio.CancelledError):
        await task
    recovered = await asyncio.wait_for(interrupted.restore(first.thread_id, storage=storage), timeout=3)
    assert recovered.history[0]["content"] == "b" * 9000
    assert recovered.output == "Saved"

    # Cancelling a stream during compression leaves the saved thread untouched.
    stream_started = asyncio.Event()

    async def wait_for_stream_cancel(*, model, messages):
        if messages[-1]["content"].startswith("{"):
            stream_started.set()
            await asyncio.Event().wait()
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Blocked", tool_calls=[]))])

    blocked = Agent(chat(wait_for_stream_cancel, model="offline"))
    first = await blocked.run("a" * 9000, storage=storage)
    await blocked.run("b" * 9000, thread_id=first.thread_id, storage=storage)
    before = await storage.load(first.thread_id)

    streamed = blocked.stream("next", thread_id=first.thread_id, storage=storage)
    try:
        async for event in streamed.stream:
            if event["type"] == "progress" and event["stage"] == "compress":
                await asyncio.wait_for(stream_started.wait(), timeout=3)
                break
    finally:
        await streamed.close()
    with TestCase().assertRaises(asyncio.CancelledError):
        await streamed.result
    assert await storage.load(first.thread_id) == before
    saved = await blocked.restore(first.thread_id, storage=storage)
    assert saved.history[0]["content"] == "b" * 9000
    assert saved.output == "Blocked"


async def check_screen_history():
    sent = []
    answer = "a" * 900

    async def reply(*, model, messages):
        compressing = messages[0]["content"].startswith("Summarize prior")
        if not compressing:
            sent[:] = messages
        text = json.dumps({"summary": "Earlier topics", "goals": []}) if compressing else answer
        usage = SimpleNamespace(prompt_tokens=1, completion_tokens=1)
        message = SimpleNamespace(content=text, tool_calls=[])
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=usage)

    def asked():
        return [message["content"] for message in sent if message["role"] == "user"]

    model = chat(reply, model="offline")
    agent = Agent(model)
    storage = memory_storage()
    ephemeral = {"rows": "r" * 4000}

    async def saved():
        return [message["content"] for message in (await agent.restore(thread_id, storage=storage)).history]

    thread_id = (await agent.run("topic 1", storage=storage, ephemeral=ephemeral)).thread_id
    omitted = False
    for i in range(2, 41):
        oldest = (await saved())[0]
        await agent.run(f"topic {i}", thread_id=thread_id, storage=storage, ephemeral=ephemeral)
        assert asked()[-2] == f"topic {i - 1}" and asked()[-1].endswith(f"topic {i}")
        dialogue = [{m["role"]: m["content"]} for m in sent[1:-1]]
        assert len(json.dumps(dialogue, separators=(",", ":"))) + 4000 <= 16 * 1024
        # Omission applies to one request. The saved thread keeps the exchange.
        omitted |= oldest not in asked() and oldest in await saved()
    assert omitted and "Earlier topics" in str(sent)

    await agent.run("topic 41", thread_id=thread_id, storage=storage, token_budget=100, ephemeral=ephemeral)
    with_screen = len(asked())
    await agent.run("topic 42", thread_id=thread_id, storage=storage, token_budget=100)
    assert len(asked()) > with_screen
    with TestCase().assertRaises(AgentError) as limit:
        await agent.run("topic 43", thread_id=thread_id, storage=storage, ephemeral={"rows": "r" * 16 * 1024})
    assert limit.exception.reason == "limit"

    # One saved answer can leave no room beside even a clock.
    for time_zone, screen in (("Asia/Tokyo", None), (None, ephemeral)):
        answer = "b" * 16300
        long = (await agent.run("long", storage=storage)).thread_id
        answer = "OK"
        screen_agent = Agent(model, time_zone=time_zone)
        result = await screen_agent.run("follow up", thread_id=long, storage=storage, ephemeral=screen)
        assert result.output == "OK" and len(asked()) == 1
        assert "dialogue" not in sent[0]["content"] and "Earlier notes" not in sent[0]["content"]


async def rejected_compression_usage():
    # Rejected summaries still consume tokens. Keep the provider's usage report.
    part = SimpleNamespace(thought=False, function_call=None, text="OK")
    candidate = SimpleNamespace(finish_reason="STOP", content=SimpleNamespace(parts=[part]))

    async def generate_content(*, contents, **options):
        compressing = contents[-1]["parts"][0]["text"].startswith("{")
        return SimpleNamespace(
            prompt_feedback=None,
            candidates=[candidate, candidate] if compressing else [candidate],
            usage_metadata=SimpleNamespace(prompt_token_count=8, candidates_token_count=2, total_token_count=10),
        )

    client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    agent = Agent(create_google(client)("offline"))
    storage = memory_storage()
    first = await agent.run("a" * 9000, storage=storage)
    await agent.run("b" * 9000, storage=storage, thread_id=first.thread_id)
    result = await agent.run("next", storage=storage, thread_id=first.thread_id)
    assert result.output == "OK" and result.usage.requests == 2
    assert (await storage.load(first.thread_id)).get("compression") is None
    assert (result.usage.input_tokens, result.usage.output_tokens, result.usage.total_tokens) == (16, 4, 20)


async def compression_outcomes():
    for failure, expected in [
        ("budget", "skipped_budget"),
        ("size", "skipped_request_size"),
        ("adapter_size", "skipped_request_size"),
        ("provider", "unavailable"),
        ("invalid", "invalid"),
        ("empty", "invalid"),
        ("shape", "invalid"),
        ("unicode", "invalid"),
    ]:
        entries = []

        class Record(logging.Handler):
            def emit(self, record):
                entries.append(record.agent_inside)

        logger = logging.Logger("compression-" + failure, logging.DEBUG)
        logger.addHandler(Record())
        attempts = 0

        def generate(question, **kwargs):
            nonlocal attempts
            compressing = question.startswith("{")
            if compressing:
                attempts += 1
                if failure == "adapter_size":
                    raise Limit("request_size")
                if failure == "provider":
                    raise RuntimeError("Unavailable")
                if failure == "unicode":
                    return {"text": "\ud800"}
                if failure == "empty":
                    return None
                if failure == "shape":
                    return {"calls": []}
                return {"text": '{"summary":"bad","goals":[],"approve":true}'}
            return {"text": "OK"}

        agent = Agent(SimpleNamespace(generate=generate), logger=logger)
        storage = memory_storage()
        first = await agent.run("a" * 9000, storage=storage)
        await agent.run("b" * 9000, thread_id=first.thread_id, storage=storage)
        if failure == "size":
            row = await storage.load(first.thread_id)
            state = json.loads(row["state"])
            messages = list(row["messages"])
            for message_id in range(5, 21, 2):
                messages.extend(
                    [
                        {"message_id": message_id, "role": "user", "content": "c" * 9000},
                        {"message_id": message_id + 1, "role": "assistant", "content": "OK"},
                    ]
                )
            state["last"] = 20
            state["pairs"] = 10
            assert await storage.save(
                first.thread_id,
                {
                    **row,
                    "state": json.dumps(state),
                    "messages": messages,
                },
                [],
            )
        result = await agent.run(
            "next",
            thread_id=first.thread_id,
            storage=storage,
            token_budget=2 if failure == "budget" else None,
        )
        assert result.output == "OK"
        assert attempts == (0 if failure in ("budget", "size") else 1)
        restored = await agent.restore(first.thread_id, storage=storage)
        assert len(restored.history) == 4
        assert [event["compressionOutcome"] for event in entries if event["event"] == "compression"] == [expected], (
            failure,
            entries,
        )
        saved_notes = (await storage.load(first.thread_id)).get("compression")
        assert saved_notes is None


def snapshot(state, version):
    return dict(state=state, version=version, messages=[])


async def check_malformed_messages(agent, storage, thread_id):
    row = await storage.load(thread_id)
    user, assistant = row["messages"][:2]
    for messages in (None, [None, assistant], [{"role": "user"}, assistant], [{**user, "content": 1}, assistant]):
        broken = SimpleNamespace(load=AsyncMock(return_value={**row, "messages": messages}), save=AsyncMock())
        for request in (
            agent.restore(thread_id, storage=broken),
            agent.run("Next", thread_id=thread_id, storage=broken),
        ):
            with TestCase().assertRaises(AgentError) as conflict:
                await request
            assert conflict.exception.reason == "thread_conflict"
        broken.save.assert_not_awaited()


async def check_redis():
    class Client:
        async def eval(self, script, count, key, *args):
            assert script and count == 1
            if not args:
                if key == "guest:one":
                    return [
                        b'{"state":"first","version":1,"messages":[],"compression":{"messageId":2,"summary":"unfinished"}}',
                        b"1",
                    ]
                if key == "guest:three":
                    return [
                        b'{"state":"first","version":1,"messages":[],"compression":{"message_id":2,"summary":"unfinished","goals":[]}}',
                        b"1",
                    ]
                return [
                    b'{"state":"first","version":1,"messages":[],"compression":{"messageId":2,"summary":"unfinished","goals":[],"version":2,"future":true}}',
                    b"1",
                ]
            assert key == "guest:one" and args[0] == "1"
            self.written = json.loads(args[1])
            assert self.written["state"] == "second"
            return 0

    for invalid in (None, False, {}):
        with TestCase().assertRaises(TypeError):
            redis_storage(Client(), prefix=invalid)
    client = Client()
    store = redis_storage(client, prefix="guest")
    assert await store.load("one") == {
        **snapshot("first", 1),
        "compression": {"message_id": 2, "summary": "unfinished"},
    }
    assert await store.load("two") == {
        **snapshot("first", 1),
        "compression": {"message_id": 2, "summary": "unfinished", "goals": [], "version": 2, "future": True},
    }
    assert await store.load("three") == snapshot("first", 1)
    assert not await store.save("one", snapshot("second", 1), [])
    notes = {"messageId": 2, "version": 2, "format": "future"}
    compressed = {**snapshot("second", 1), "compression": dict(notes)}
    assert not await store.save("one", compressed, [])
    assert client.written["compression"] == notes

    invalid_client = SimpleNamespace(eval=AsyncMock(return_value=None))
    with TestCase().assertRaises(TypeError):
        await redis_storage(invalid_client).save("one", snapshot("second", 1), [])


async def check_read_history():
    sample = json.loads(Path(__file__).with_name("read-history.json").read_text())
    lookup = sample["tools"][0]
    backing = memory_storage()

    class Storage:
        async def load(self, key):
            return await backing.load(key)

        async def save(self, key, row, added):
            assert all("tools" not in m for m in added)
            return await backing.save(key, row, added)

    storage = Storage()
    lookups = 0

    @tool()
    def find_booking(venue: str = "West") -> dict[str, str]:
        """Find a reservation."""
        nonlocal lookups
        lookups += 1
        assert venue == lookup["input"]["venue"]
        return lookup["output"]

    args = lookup["input"]
    prompts = []

    class Model:
        def generate(self, question, *, history, **options):
            prompts.append(history)
            if len(prompts) == 1:
                self.first_files = list(options.get("files", ()))
                return {"calls": [{"name": "find_booking", "args": args}]}
            return {"text": sample["answer"]}

    agent = Agent(Model(), tools=[find_booking])
    first = await agent.run(sample["question"], storage=storage)
    key = first.thread_id
    assert (await storage.load(key))["messages"][1]["tools"] == sample["tools"]
    assert "B42" not in str((await agent.restore(key, storage=storage)).history)
    args = {}
    prompts.clear()
    await agent.run(sample["question"], thread_id=key, storage=storage)
    defaulted = (await storage.load(key))["messages"]
    assert prompts[-1][0]["previousReads"][0]["call"]["args"] == lookup["input"]
    assert defaulted[1]["tools"] == sample["tools"]
    assert "tools" not in defaulted[-1]
    args = lookup["input"]
    prompts.clear()
    before = lookups
    await agent.run(sample["question"], thread_id=key, storage=storage)
    assert lookups == before + 1
    assert [t["result"] for m in prompts[0] for t in m.get("previousReads", [])] == [lookup["output"]]
    assert all("previousReads" not in m for m in prompts[-1])
    assert prompts[-1][-1]["result"] == lookup["output"]
    repeated = (await storage.load(key))["messages"]
    assert [t for m in repeated for t in m.get("tools", [])] == sample["tools"]
    assert repeated[-1]["tools"] == sample["tools"]
    for i in range(1, 6):
        await agent.run(sample["followup"], thread_id=key, storage=storage)
        prior = [t for m in prompts[-1] for t in m.get("previousReads", [])]
        assert len(prior) == int(i <= 4)
        if prior:
            assert prior[0]["call"]["args"] == lookup["input"]
            assert prior[0]["result"] == lookup["output"]
    assert "B42" not in str(await storage.load(key))

    def numeric_lookup(identifier):
        @tool()
        def find_booking(venue: str) -> dict[str, int]:
            """Look up a numeric identifier."""
            return {"id": identifier}

        return find_booking

    for identifier in (2**53 + 1, 2**64 - 1, -(2**63)):
        prompts.clear()
        numeric = await Agent(Model(), tools=[numeric_lookup(identifier)]).run(sample["question"], storage=storage)
        received = prompts[-1][-1]["result"]["id"]
        assert type(received) is int and received == identifier
        assert "tools" not in (await storage.load(numeric.thread_id))["messages"][-1]

    for identifier in (2**64, 2**64 + 1, -(2**63) - 1):
        prompts.clear()
        with TestCase().assertRaises(AgentError) as error:
            await Agent(Model(), tools=[numeric_lookup(identifier)]).run(sample["question"], storage=storage)
        assert error.exception.reason == "error"
        assert len(prompts) == 1

    # Escaping a stored read again inside the provider's tool message can exceed its request limit.
    requests = []

    async def reply(*, model, messages, tools):
        requests.append(messages)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=sample["answer"], tool_calls=[]))]
        )

    prompts.clear()
    large = await agent.run(sample["question"], storage=storage)
    row = await storage.load(large.thread_id)
    row["messages"][1]["tools"][0]["output"]["booking"] = "\\" * 3500
    assert await storage.save(large.thread_id, row, [])
    via_chat = Agent(chat(reply, model="offline"), tools=[find_booking])
    result = await via_chat.run(
        sample["question"], storage=storage, thread_id=large.thread_id, instructions="a" * 52000
    )
    assert result.output == sample["answer"]
    assert len(requests) == 1 and [m["role"] for m in requests[0]] == ["system", "user", "assistant", "user"]

    prompts.clear()
    private = await agent.run(sample["question"], storage=storage, ephemeral={"screen": "private"})
    assert "B42" not in str(await storage.load(private.thread_id))
    prompts.clear()
    changed = await agent.run(sample["question"], storage=storage)
    row = await storage.load(changed.thread_id)
    row["messages"][1]["tools"][0]["output"]["booking"] = "B41"
    assert await storage.save(changed.thread_id, row, [])
    prompts.clear()
    await agent.run(sample["question"], thread_id=changed.thread_id, storage=storage)
    assert [t["result"]["booking"] for m in prompts[-1] for t in m.get("previousReads", [])] == ["B41"]
    assert prompts[-1][-1]["result"] == lookup["output"]

    # An empty group stops selection before older results.
    row = await storage.load(changed.thread_id)
    row["messages"][-1]["tools"] = []
    assert await storage.save(changed.thread_id, row, [])
    await agent.run(sample["followup"], storage=storage, thread_id=changed.thread_id)
    assert all("previousReads" not in m for m in prompts[-1])
    assert all("tools" not in m for m in (await storage.load(changed.thread_id))["messages"])
    prompts.clear()
    prior = await agent.run(sample["question"], storage=storage)
    # A file added while revalidating a saved lookup belongs to the next question.
    files = []

    def attach(value):
        if not files:
            files.append({"media_type": "image/png", "data": b"1"})
        return value

    def with_file():
        @tool()
        def find_booking(venue: Annotated[str, AfterValidator(attach)]) -> dict[str, str]:
            """Find a reservation."""
            return lookup["output"]

        return find_booking

    model = Model()
    attached = Agent(model, tools=[with_file()])
    await attached.restore(prior.thread_id, storage=storage)
    assert not files, "Restoring dialogue must skip lookup validation"
    prompts.clear()
    await attached.run(sample["followup"], storage=storage, thread_id=prior.thread_id, files=files)
    assert files and not model.first_files
    assert prompts[0][0]["previousReads"][0]["result"] == lookup["output"]
    prompts.clear()
    pending = attached.stream(sample["question"], storage=storage, thread_id=prior.thread_id, files=files)
    files[0]["data"] = b"2"
    files.clear()
    await pending.result
    assert model.first_files == [{"media_type": "image/png", "data": b"1"}]
    assert all("previousReads" not in m for m in prompts[0])
    assert prompts[-1][-1]["result"] == lookup["output"]
    assert all("tools" not in m for m in (await storage.load(prior.thread_id))["messages"])
    # A stored string must never bypass schema validation as a pre-encoded read.
    invalid = {**lookup, "output": {"booking": 42}}
    for tools in ([invalid], [json.dumps(invalid)], json.dumps([invalid])):
        prompts.clear()
        stale = await agent.run(sample["question"], storage=storage)
        row = await storage.load(stale.thread_id)
        row["messages"][1]["tools"] = tools
        assert await storage.save(stale.thread_id, row, [])
        await agent.run(sample["followup"], storage=storage, thread_id=stale.thread_id)
        assert all("previousReads" not in m for m in prompts[-1])
        assert "tools" not in (await storage.load(stale.thread_id))["messages"][1]


async def check_read_bounds():
    sample = json.loads(Path(__file__).with_name("read-history.json").read_text())
    recheck = sample["recheck"]
    storage = memory_storage()
    prompts = []
    calls = []
    steps = []

    @tool()
    def check(key: str) -> Any:
        """Return the requested data."""
        calls.append(key)
        return nested if key == "deep" else {"key": key, "data": "x" * recheck["sizes"][key]}

    class Model:
        def generate(self, question, *, history, **options):
            prompts.append(
                [t["result"] for m in history for t in m.get("previousReads", [])]
                + [m["result"] for m in history if "call" in m]
            )
            if steps:
                return {"calls": [{"name": "check", "args": {"key": steps.pop(0)}}]}
            return {"text": "ok"}

    agent = Agent(Model(), tools=[check])
    steps.append("old")
    first = await agent.run("a" * recheck["questionBytes"], storage=storage)
    steps.extend(["repeat", "id"])
    await agent.run("important", storage=storage, thread_id=first.thread_id)
    steps.append("repeat")
    await agent.run(
        "latest", storage=storage, thread_id=first.thread_id, instructions="t" * recheck["instructionBytes"]
    )
    assert calls == recheck["calls"]
    # Removing an exact repeat must not add older reads or evict the recent ID.
    assert [value["key"] for value in prompts[-2]] == recheck["before"]
    assert [value["key"] for value in prompts[-1]] == recheck["after"]
    serializer = TypeAdapter(Any)
    for depth in sample["depths"]:
        nested = "B42"
        for _ in range(depth):
            nested = [nested]
        try:
            serializer.dump_python(nested, mode="json")
            expected = [nested]
        except ValueError as error:
            # Some platforms cannot encode a result saved by another SDK.
            assert "Maximum serialization depth exceeded" in str(error)
            expected = []
        steps.append("deep" if expected else "id")
        turn = await agent.run(sample["question"], storage=storage)
        row = await storage.load(turn.thread_id)
        if expected:
            assert prompts[-1] == expected
            assert row["messages"][1]["tools"][0]["output"] == nested
        else:
            row["messages"][1]["tools"][0]["output"] = nested
            assert await storage.save(turn.thread_id, row, [])
        before = len(calls)
        await agent.run(sample["followup"], storage=storage, thread_id=turn.thread_id, instructions="abc")
        assert len(calls) == before and prompts[-1] == expected
        assert (await storage.load(turn.thread_id))["messages"][0]["content"] == sample["question"]


async def check_selection(method, mode):
    # The booking selected at submission stays fixed while the app can still revoke access.
    ephemeral = {"selected": {"booking": "B42"}}
    context = SimpleNamespace(allowed=True)

    def switch_booking():
        ephemeral["selected"]["booking"] = "B43"
        context.allowed = mode != "revoked"

    seen = []
    writes = []

    def preview(booking, *, context):
        return {"revision": "1", "summary": "Move to 19:00?", "changes": {"booking": booking}}

    @tool(id="booking.update", enabled=lambda context: context.allowed, preview=preview)
    def change(booking: str, *, context) -> str:
        """Move the booking to 19:00."""
        writes.append(booking)
        return "Saved"

    def generate(prompt, *, tools, **kwargs):
        bookings = re.findall("B4[23]", prompt)
        seen.extend(bookings)
        if not tools:
            return {"text": "Unavailable"}
        return {"calls": [{"name": "change", "args": {"booking": bookings[0]}}]}

    agent = Agent(SimpleNamespace(generate=generate), tools=[change], version="1")
    question = "Move this booking to 19:00"
    storage = memory_storage()
    options = dict(storage=storage, ephemeral=ephemeral, context=context, preview=mode == "preview")
    if method == "run":

        async def load(key):
            switch_booking()
            return await storage.load(key)

        options["storage"] = SimpleNamespace(load=load, save=storage.save)
        result = await agent.run(question, **options)
    elif method == "stream":
        pending = agent.stream(question, **options)
        switch_booking()
        result = await pending.result
    else:
        scope = {"method": "POST", "headers": [(b"content-type", b"application/json")]}
        packets = asyncio.Queue()
        packets.put_nowait({"type": "http.request", "body": json.dumps({"question": question}).encode()})

        async def receive():
            switch_booking()
            return await packets.get()

        send = AsyncMock()
        await agent.handle(scope, receive, send, **options)
        result = SimpleNamespace(**json.loads(send.await_args.args[0]["body"]))
    assert seen == ["B42"], seen
    assert writes == (["B42"] if mode == "execute" else [])
    assert result.status == {"preview": "pending", "execute": "executed", "revoked": "completed"}[mode]
    if mode == "preview":
        assert result.changes == {"booking": "B42"}


async def check_cancelled_claim(stage):
    rows = memory_storage()
    claimed = False
    checks = 0

    async def save(key, thread, added):
        nonlocal claimed
        await asyncio.sleep(0)  # Receipt storage can suspend after a synchronous cancellation.
        saved = await rows.save(key, thread, added)
        claimed = json.loads(thread["state"])["action"]["state"] == "claimed"
        if claimed and stage == "save":
            asyncio.current_task().cancel()
        return saved

    def enabled(context):
        nonlocal checks
        if not claimed:
            return True
        checks += 1
        if stage == "save" or (stage == "enabled" and checks > 1):
            raise AssertionError("Cancelled request has no active scope")
        if checks == (1 if stage == "enabled" else 2):
            target = asyncio.current_task() if stage == "commit-task" else caller
            target.cancel()
        return True

    @tool(
        id="booking.update",
        enabled=enabled,
        preview=lambda **kwargs: {"revision": "1", "summary": "Reserve?", "changes": {"seats": 2}},
    )
    def change() -> str:
        raise AssertionError("Cancelled write")

    storage = SimpleNamespace(load=rows.load, save=save)
    offer = await change(storage=storage)
    decision = dict(action_id=offer.action_id, action="approve", storage=storage)
    caller = asyncio.create_task(change(**decision))
    with TestCase().assertRaises(asyncio.CancelledError):
        await caller
    stopped = await change.restore(offer.thread_id, storage=storage)
    assert stopped.status == "not_executed" and stopped.action_id == offer.action_id
    assert await change(**decision) == stopped


async def check_approval_bounds():
    bounds = json.loads(Path(__file__).with_name("approval-bounds.json").read_text())
    receipt = "席" * (bounds["receiptBytes"] // 3) + "!"
    storage = memory_storage()
    writes = []

    def nested(depth):
        value = 1
        for _ in range(depth):
            value = [value]
        return value

    seats = nested(bounds["inputDepth"])
    changes = {"seats": 1}

    @tool(
        id="booking.update",
        preview=lambda **kwargs: {"revision": "1", "summary": "Seats?", "changes": changes},
    )
    def change(seats: Any) -> dict[str, Any]:
        """Reserve seats."""
        writes.append(seats)
        return {"status": "completed", "text": receipt, "extra": nested(bounds["resultDepth"])}

    class Model:
        def generate(self, question, **kwargs):
            if question.startswith("Reserve"):
                return {"calls": [{"name": "change", "args": {"seats": seats}}]}
            return {"text": "Hi"}

    chat = Agent(Model(), tools=[change], version="1")
    thread_id = (await chat.run("Hello".ljust(bounds["questionBytes"]), storage=storage)).thread_id
    question = "Reserve seats".ljust(bounds["questionBytes"])
    first = await chat.run(question, thread_id=thread_id, storage=storage)
    saved = await chat.restore(thread_id, storage=storage)
    assert saved.action_id == first.action_id
    assert saved.history == [{"role": "user", "content": question}]
    changes = {"seats": nested(bounds["termsDepth"])}
    revised = await chat.run(action_id=first.action_id, action="approve", storage=storage)
    assert revised.status == "pending" and revised.action_id != first.action_id
    assert (await chat.restore(thread_id, storage=storage)).changes == changes
    assert not writes

    async def check_receipt(offer, expected):
        decision = dict(action_id=offer.action_id, action="approve", storage=storage)
        result = await chat.run(**decision)
        assert result.status == "executed"
        assert result.output == expected
        assert (await storage.load(offer.thread_id))["messages"][-1]["content"] == expected
        assert (await chat.restore(offer.thread_id, storage=storage)).output == expected
        assert await chat.run(**decision) == result

    await check_receipt(revised, receipt)
    assert writes == [seats]
    receipt += "!"
    await check_receipt(await chat.run("Reserve seats", storage=storage), "Action completed.")
    assert writes == [seats, seats]

    # A completed answer survives even when its whole pair falls outside the history window.
    large = await chat.stream("Hello".ljust(bounds["oversizedHistoryQuestionBytes"]), storage=storage).result
    reopened = await chat.restore(large.thread_id, storage=storage)
    assert reopened.status == "completed" and reopened.output == large.output
    assert reopened.history == [] and reopened.usage.requests == 0
    assert (await storage.load(large.thread_id))["version"] == 1

    # The question fits on input but exceeds the history budget by one byte.
    long = "Reserve".ljust(bounds["oversizedHistoryQuestionBytes"])
    expiring = await chat.run(long, storage=storage)
    with patch("time.time_ns", return_value=expiring.expires_at * 1_000_000):
        expired = await chat.restore(expiring.thread_id, storage=storage)
        assert expired.status is None and expired.history == []
        assert (await storage.load(expiring.thread_id))["messages"][0]["content"] == long
        reply = await chat.run("Hi", thread_id=expiring.thread_id, instructions="brief", storage=storage)
        assert reply.output == "Hi"

    direct = await change(nested(bounds["termsDepth"]), storage=storage)
    assert await change.restore(direct.thread_id, storage=storage) == direct
    assert (await change(action_id=direct.action_id, action="reject", storage=storage)).status == "rejected"
    assert writes == [seats, seats]


async def main():
    for method in ("run", "stream", "handle"):
        for mode in ("preview", "execute", "revoked"):
            await check_selection(method, mode)
    for stage in ("save", "enabled", "commit", "commit-task"):
        await check_cancelled_claim(stage)
    await check_approval_bounds()
    await check_read_bounds()
    await check_read_history()
    await check_compression()
    await check_screen_history()
    await compression_outcomes()
    await rejected_compression_usage()
    agent = Agent(chat(create, model="offline"))
    await check_redis()
    a, b = memory_storage(), memory_storage()
    assert await a.save("one", snapshot("first", 0), [])
    assert not await a.save("one", snapshot("duplicate", 0), [])
    assert await a.save("one", snapshot("second", 1), [])
    assert not await a.save("one", snapshot("stale", 1), [])
    assert await a.load("one") == snapshot("second", 2)
    reply = await agent.run("Private question")
    assert reply.status == "completed" and reply.output == "How many guests?" and reply.thread_id is None
    assert not {"text", "action_status", "finish_reason", "total_tokens", "limit_reason"}.intersection(vars(reply))
    first, other = await asyncio.gather(agent.run("Table", storage=a), agent.run("Birthday", storage=b))
    reopened = await Agent(object()).restore(first.thread_id, storage=a)
    assert reopened.thread_id == first.thread_id and reopened.status == "completed"
    assert reopened.output == first.output
    assert reopened.history == [
        {"role": "user", "content": "Table"},
        {"role": "assistant", "content": "How many guests?"},
    ]
    with TestCase().assertRaises(AgentError):
        await agent.restore(first.thread_id, storage=b)
    with TestCase().assertRaises(AgentError) as conflict:
        await agent.run("Four", thread_id=first.thread_id, storage=b)
    assert conflict.exception.reason == "thread_conflict"
    assert "Restore" in str(conflict.exception)
    assert (await a.load(first.thread_id))["version"] == 1
    assert (await agent.run("Four", thread_id=first.thread_id, storage=a)).output == "Table/How many guests?"
    assert (await agent.run("Four", thread_id=other.thread_id, storage=b)).output == "Birthday/How many guests?"
    dinner = await agent.run("Table for four?", storage=a)
    six = await agent.run("What about six?", thread_id=dinner.thread_id, storage=a)
    recall = await agent.run("How many did I ask for first?", thread_id=dinner.thread_id, storage=a)
    assert recall.output == "Table for four?/How many guests?/What about six?/Table for four?/How many guests?"
    saved = await agent.restore(dinner.thread_id, storage=a)
    assert [message["content"] for message in saved.history] == [
        "Table for four?",
        dinner.output,
        "What about six?",
        six.output,
        "How many did I ask for first?",
        recall.output,
    ]
    await check_malformed_messages(agent, a, first.thread_id)
    assert await a.save(first.thread_id, snapshot("", 2), [])
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", thread_id=first.thread_id, storage=a)
    assert (await a.load(first.thread_id))["state"] == ""


if __name__ == "__main__":
    asyncio.run(main())
