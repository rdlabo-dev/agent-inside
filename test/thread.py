import asyncio
import json
import logging
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock

from agent_inside import Agent, AgentError, memory_storage
from agent_inside._limits import Limit
from agent_inside.providers import chat
from agent_inside.redis import redis_storage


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
    agent = Agent(chat(reply, model="offline"), logger=logger)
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
    assert len(prompts[-2]) == 2
    assert "private screen" not in str(prompts[-2])
    assert json.loads(prompts[-2][-1]["content"])["dialogue"][0] == ["Topic 0".ljust(335, "."), "OK"]
    row = await storage.load(thread_id)
    assert row["messages"][-1]["message_id"] == 84 and row["version"] == 42
    assert row["compression"] == {"message_id": 42, "version": 1, **notes}
    assert [event["compressionOutcome"] for event in entries if event["event"] == "compression"] == ["accepted"]
    assert any(event["event"] == "generate" and event.get("purpose") == "compress" for event in entries)
    assert row["messages"][0]["message_id"] == 43
    assert (await agent.restore(thread_id, storage=storage)).history[0]["content"] == "Topic 21".ljust(335, ".")
    assert len(prompts) == 43 and json.loads(prompts[-1][2]["content"]) == notes
    assert prompts[-1][-1]["content"] == "Change dinner to three"

    # Legacy, incomplete and future notes never block recovery of the retained originals.
    expected = await agent.restore(thread_id, storage=storage)
    supported = {**row["compression"], "future": {"kept": True}}
    legacy = dict(supported)
    del legacy["version"]
    future = {**supported, "version": 2}
    incomplete = dict(supported)
    del incomplete["goals"]
    null_version = {**supported, "version": None}
    for compression, included, preserved in (
        (supported, True, True),
        (legacy, True, True),
        (future, False, True),
        ({**supported, "version": 0}, False, False),
        (null_version, False, False),
        (incomplete, False, False),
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
        if preserved:
            written = writes[-1]["compression"]
            if isinstance(written, str):
                written = json.loads(written)
            assert written["future"] == {"kept": True}
        else:
            assert writes[-1].get("compression") is None

    raw_current = (
        '{"messageId":%d,"version":1,"summary":"Terrace declined","goals":[],"huge":9007199254740992}'
        % row["compression"]["message_id"]
    )
    for future_shape in (
        {"messageId": row["compression"]["message_id"], "version": 2, "format": "future"},
        {"version": 2, "message_id": "opaque", "messageId": "wire", "huge": 10**400},
        raw_current,
    ):
        damaged_row = {**row, "compression": future_shape}
        writes = []

        async def save_future(key, thread, added):
            writes.append(thread)
            return True

        damaged = SimpleNamespace(load=AsyncMock(return_value=damaged_row), save=save_future)
        assert (await agent.run("Check", thread_id=thread_id, storage=damaged)).output == "OK"
        expected = future_shape if isinstance(future_shape, str) else json.dumps(future_shape, separators=(",", ":"))
        assert writes[-1]["compression"] == expected
        state = json.loads(writes[-1]["state"])
        assert state["last"] is None
        assert type(state["opaqueLast"]) is int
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

    # A host callback failure must not be mistaken for a model failure.
    first = await agent.run("a" * 9000, storage=storage)
    await agent.run("b" * 9000, thread_id=first.thread_id, storage=storage)

    def progress(event):
        if event == "compress":
            raise RuntimeError("Host stopped")

    with TestCase().assertRaisesRegex(RuntimeError, "Host stopped"):
        await agent.run("next", thread_id=first.thread_id, storage=storage, on_progress=progress)
    saved = await agent.restore(first.thread_id, storage=storage)
    assert saved.history[0]["content"] == "b" * 9000
    assert saved.output == "OK"


async def compression_outcomes():
    for failure, expected in [
        ("budget", "skipped_budget"),
        ("size", "skipped_request_size"),
        ("unsupported", "skipped_unsupported"),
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
        future_notes = None
        if failure in ("size", "unsupported"):
            row = await storage.load(first.thread_id)
            state = json.loads(row["state"])
            messages = list(row["messages"][2:] if failure == "unsupported" else row["messages"])
            for message_id in range(5, 21, 2):
                messages.extend(
                    [
                        {"message_id": message_id, "role": "user", "content": "c" * 9000},
                        {"message_id": message_id + 1, "role": "assistant", "content": "OK"},
                    ]
                )
            state["last"] = 20
            state["pairs"] = 9 if failure == "unsupported" else 10
            if failure == "unsupported":
                future_notes = {"messageId": 2, "version": 2, "format": "future"}
            assert await storage.save(
                first.thread_id,
                {
                    **row,
                    "state": json.dumps(state),
                    "messages": messages,
                    **({"compression": future_notes} if future_notes else {}),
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
        assert attempts == (0 if failure in ("budget", "size", "unsupported") else 1)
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
        "compression": {"messageId": 2, "summary": "unfinished", "goals": [], "version": 2, "future": True},
    }
    assert await store.load("three") == snapshot("first", 1)
    assert not await store.save("one", snapshot("second", 1), [])
    notes = {"messageId": 2, "version": 2, "format": "future"}
    compressed = {**snapshot("second", 1), "compression": dict(notes)}
    assert not await store.save("one", compressed, [])
    assert client.written["compression"] == json.dumps(notes, separators=(",", ":"))

    portable = {"messageId": 2, "version": 1, "summary": "Earlier", "goals": [], "safe": 9007199254740991}
    assert not await store.save("one", {**snapshot("second", 1), "compression": dict(portable)}, [])
    assert client.written["compression"] == portable
    for extension in ({"huge": 10**20}, {"fraction": 0.1}):
        nonportable = {**portable, **extension}
        assert not await store.save("one", {**snapshot("second", 1), "compression": dict(nonportable)}, [])
        assert client.written["compression"] == json.dumps(nonportable, separators=(",", ":"))

    invalid_client = SimpleNamespace(eval=AsyncMock(return_value=None))
    with TestCase().assertRaises(TypeError):
        await redis_storage(invalid_client).save("one", snapshot("second", 1), [])


async def main():
    await check_compression()
    await compression_outcomes()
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
    assert await a.save(first.thread_id, snapshot("", 2), [])
    with TestCase().assertRaises(ValueError):
        await agent.run("Again", thread_id=first.thread_id, storage=a)
    assert (await a.load(first.thread_id))["state"] == ""


if __name__ == "__main__":
    asyncio.run(main())
