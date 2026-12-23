import asyncio
import json
from contextlib import asynccontextmanager
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Literal, TypedDict

from agent_inside import Agent, AgentError, tool

cases = json.loads(Path(__file__).with_suffix(".json").read_text())
effects = []


def account(rows):
    @asynccontextmanager
    async def storage(key):
        async def load():
            return rows.get(key)

        async def save(data):
            effects.append("save")
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    return storage


def generate(question, **kwargs):
    effects.append("model")
    return {"text": "echo"}


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


def preview(guests: int, *, context):
    effects.append("preview")
    return {"revision": "1", "summary": "Change guests?", "changes": {"guests": guests}}


@tool(id="booking.update", preview=preview)
def update(guests: int) -> Receipt:
    """Change the number of guests"""
    effects.append("execute")
    return {"status": "completed", "text": f"Guests {guests}"}


model = SimpleNamespace(generate=generate)
chat = Agent(model)
actions = Agent(model, tools=[update], version="1")
keys = {"threadId": "thread_id", "actionId": "action_id", "approvalTimeoutMs": "approval_timeout_ms"}


async def main():
    pending, history = {}, {}
    offer = await update(3, storage=account(pending))
    first = await chat.run("first", storage=account(history))

    async def invoke(test):
        call = test["call"]
        rows = deepcopy(pending) if call == "direct" else {}
        options = {keys.get(k, k): offer.action_id if v == "$offer" else v for k, v in test.get("options", {}).items()}
        if test.get("storage") == "saved":
            key = options["thread_id"]
            rows[key] = {**deepcopy(history[first.thread_id]), "id": key}
        access = {} if test.get("storage") is False else {"storage": account(rows)}
        if call == "run":
            result = await chat.run(test.get("question", "hi"), **options, **access)
            return {"status": result.status, "thread": bool(result.thread_id)}
        if call == "decision":
            return await actions.run(**options, **access)
        if call == "direct":
            return await update(**options, **access)
        if call == "propose":
            result = await update(**test["args"], **options, **access)
            if "action" not in test:
                return result
            assert isinstance(result.expires_at, int)
            version, thread, identifier = result.action_id.split(".")
            assert thread == result.thread_id and identifier
            decision = await update(action_id=result.action_id, action=test["action"], **access)
            restored = await update.restore(thread, **access)
            assert restored.action_id == result.action_id
            return {
                "status": result.status,
                "actionVersion": version,
                "decision": decision.status,
                "restored": restored.status,
                "previews": effects.count("preview"),
                "writes": effects.count("execute"),
            }
        raise AssertionError(f"Unknown API call: {call}")

    for test in cases:
        effects.clear()
        name, expected = test["name"], test["expect"]
        try:
            actual = await invoke(test)
        except AgentError as error:
            assert error.reason == expected, name
        except (TypeError, ValueError) as error:
            assert expected == "validation", name
            if test["call"] == "propose" and "approvalTimeoutMs" in test.get("options", {}):
                assert isinstance(error, ValueError) and "approval_timeout_ms" in str(error), name
        else:
            assert actual == expected, name
            continue
        assert not effects, (name, effects)
    print(f"Python {len(cases)} API cases passed")


if __name__ == "__main__":
    asyncio.run(main())
