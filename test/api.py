import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Literal, TypedDict

from agent_inside import Agent, AgentError, tool
from tools import tables

cases = json.loads(Path(__file__).with_suffix(".json").read_text())
effects = []


class Account:
    def __init__(self, rows):
        self.rows = rows

    async def load(self, key):
        return self.rows.get(key)

    async def save(self, key, data, added):
        effects.append("save")
        if self.rows.get(key, {}).get("version", 0) != data["version"]:
            return False
        self.rows[key] = dict(
            data,
            version=data["version"] + 1,
        )
        return True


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


model = SimpleNamespace(generate=generate, review=lambda *args, **kwargs: "accept")
chat = Agent(model)
actions = Agent(model, tools=[update], version="1")
keys = {"threadId": "thread_id", "actionId": "action_id", "approvalTimeoutMs": "approval_timeout_ms"}


async def main():
    pending, history = {}, {}
    offer = await update(3, storage=Account(pending))
    first = await chat.run("first", storage=Account(history))

    original = Agent(model, version="1")
    requests = {}
    thread_id = (await original.run("Change my booking to four guests", storage=Account(requests))).thread_id

    async def invoke(test):
        call = test["call"]
        rows = pending.copy() if call == "direct" else {}
        options = {keys.get(k, k): offer.action_id if v == "$offer" else v for k, v in test.get("options", {}).items()}
        if test.get("storage") == "saved":
            key = options["thread_id"]
            rows[key] = dict(
                history[first.thread_id],
                state=json.dumps({**json.loads(history[first.thread_id]["state"]), "id": key}),
                version=1,
            )
        access = {} if test.get("storage") is False else {"storage": Account(rows)}
        if call == "run":
            result = await chat.run(test.get("question", "hi"), **options, **access)
            return {"status": result.status, "thread": bool(result.thread_id)}
        if call == "addAction":
            storage = Account(requests.copy())
            request = {"thread_id": thread_id, "storage": storage}
            question = "What did I ask for?"

            async def reason(result):
                try:
                    return await result
                except AgentError as error:
                    return error.reason

            restore = await reason(actions.restore(thread_id, storage=storage))
            run = await reason(actions.run(question, **request))
            reply = actions.stream(question, **request)
            stream = await reason(reply.result)
            assert not [event async for event in reply.stream]
            immediate = await reason(actions.run(question, preview=False, **request))
            assert not effects
            resumed = await original.run(question, **request)
            assert resumed.thread_id == thread_id
            return {
                "restore": restore,
                "run": run,
                "stream": stream,
                "immediate": immediate,
                "resumed": resumed.status,
            }
        if call == "addRead":
            storage = Account(requests.copy())
            expanded = Agent(model, tools=[tables], version="1")
            restored = await expanded.restore(thread_id, storage=storage)
            assert not effects
            continued = await expanded.run("What did I ask for?", thread_id=thread_id, storage=storage)
            assert continued.thread_id == thread_id
            try:
                await original.restore(thread_id, storage=storage)
            except AgentError as error:
                return {"restored": restored.output, "continued": continued.status, "rollback": error.reason}
            raise AssertionError("Restored after removing the added tool")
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
