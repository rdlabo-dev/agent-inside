# Shared API contract vectors for both SDKs. Cases live in api.json; this
# harness translates them into Python spelling. Keep behavior expectations
# language-neutral: validation means a client-side error before any model call
# or durable write, never an AgentError turn stop.
import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Literal, TypedDict

from agent_inside import Agent, AgentError, tool

cases = json.loads((Path(__file__).parent / "api.json").read_text())
wellformed = cases["uuids"]["actionId"]
thread_uuid = cases["uuids"]["thread"]


def substitute(value):
    if value == "actionId":
        return wellformed
    if value == "thread":
        return thread_uuid
    if isinstance(value, list):
        return [substitute(v) for v in value]
    if isinstance(value, dict):
        return {k: substitute(v) for k, v in value.items()}
    return value


def account():
    rows = {}

    @asynccontextmanager
    async def storage(key):
        async def load():
            return rows.get(key)

        async def save(data):
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    return storage


model_calls = 0


def generate(question, **kwargs):
    global model_calls
    model_calls += 1
    return {"text": "echo"}


echo = SimpleNamespace(generate=generate)


async def expect_validation(name, coro):
    before = model_calls
    try:
        await coro
    except AgentError as error:
        raise AssertionError(f"{name}: validation must not become a turn stop: {error}")
    except (TypeError, ValueError):
        pass
    else:
        raise AssertionError(f"{name}: accepted invalid input")
    assert model_calls == before, f"{name}: validation must precede any model call"


async def expect_stop(name, coro, reason):
    try:
        await coro
    except AgentError as error:
        assert error.reason == reason, f"{name}: {error.reason} != {reason}"
    else:
        raise AssertionError(f"{name}: expected AgentError")


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


def preview(guests: int, *, context):
    return {"revision": "1", "summary": "Change guests?", "changes": {"guests": guests}}


@tool(id="booking.update", preview=preview)
def update(guests: int) -> Receipt:
    """Change the number of guests"""
    return {"status": "completed", "text": f"Guests {guests}"}


async def main():
    # run vectors on a chat agent without actions.
    chat = Agent(echo)
    for vector in cases["run"]:
        name = vector["name"]
        storage = account() if vector.get("storage") else None
        access = {"storage": storage} if storage else {}
        if vector["kind"] == "objectQuestion":
            coro = chat.run({"threadId": thread_uuid, "question": "hi"}, **access)
        elif vector["kind"] == "followUp":
            coro = chat.run("hi", thread_id=substitute(vector["threadId"]), **access)
        else:
            options = dict(access)
            if vector.get("misspelledTimeout"):
                options["approvalTimeout"] = 1
            if vector.get("decisionKey"):
                options["action_id"] = wellformed
            coro = chat.run("hi", **options)
        if vector.get("throws") == "validation":
            await expect_validation(name, coro)
            continue
        if vector.get("stop"):
            await expect_stop(name, coro, vector["stop"])
            continue
        result = await coro
        assert result.status == vector["status"], name
        if vector["thread"]:
            assert result.thread_id, f"{name}: expected a thread"
        else:
            assert not result.thread_id, f"{name}: expected no thread"

    # decision vectors on an agent with actions.
    actions = Agent(echo, tools=[update], version="1")
    for vector in cases["decisions"]:
        name = vector["name"]
        fields = {k: substitute(v) for k, v in vector["fields"].items()}
        kwargs = {}
        for key, value in fields.items():
            kwargs[{"actionId": "action_id"}.get(key, key)] = value
        if vector.get("storage"):
            kwargs["storage"] = account()
        coro = actions.run(**kwargs)
        if vector.get("throws") == "validation":
            await expect_validation(name, coro)
        elif vector.get("stop"):
            await expect_stop(name, coro, vector["stop"])
        else:
            raise AssertionError(f"{name}: unknown expectation")

    # direct action vectors on the standalone tool.
    context = SimpleNamespace()
    for vector in cases["direct"]:
        name = vector["name"]
        use_storage = vector.get("storage", True)
        access = {"context": context, "version": "1"}
        if use_storage:
            access["storage"] = account()
        if vector["kind"] == "scenario":
            offer = await update(3, **access)
            assert offer.status == "pending", name
            approved = await update(action_id=offer.action_id, action="approve", **access)
            assert approved.status == "executed", name
            restored = await update.restore(offer.thread_id, **access)
            assert restored.status == "executed", name
            continue
        if vector["kind"] == "propose":
            options = dict(access)
            if "timeout" in vector:
                options["approval_timeout_ms"] = vector["timeout"]
            args = substitute(vector["args"])
            coro = update(args["guests"], **options)
            if vector.get("throws") == "validation":
                await expect_validation(name, coro)
                continue
            offer = await coro
            assert offer.status == vector["status"], name
            assert offer.action_id.startswith("v1."), f"{name}: action id format"
            assert isinstance(offer.expires_at, int), name
            continue
        if vector["kind"] == "decision":
            fields = {k: substitute(v) for k, v in vector["fields"].items()}
            kwargs = dict(access)
            for key, value in fields.items():
                kwargs[{"actionId": "action_id"}.get(key, key)] = value
            if "timeout" in vector:
                kwargs["approval_timeout_ms"] = vector["timeout"]
            if vector.get("prior"):
                kwargs["prior"] = []
            await expect_validation(name, update(**kwargs))
            continue
        if vector["kind"] == "decisionMixedArgs":
            await expect_validation(
                name, update(3, action_id=wellformed, action="approve", **access)
            )
            continue
        raise AssertionError(f"{name}: unknown kind")

    print("api.py ok")


if __name__ == "__main__":
    asyncio.run(main())
