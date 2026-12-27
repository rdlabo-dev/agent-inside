import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Literal, TypedDict
from unittest import TestCase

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
    if "update" in kwargs["tools"] and question != "Hello":
        return {"calls": [{"name": "update", "args": {"guests": 4}}]}
    return {"text": "echo"}


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


def preview(guests: int, *, context):
    effects.append("preview")
    return {"revision": "1", "summary": "Change guests?", "changes": {"guests": guests}}


@tool(id="booking.update", preview=preview, enabled=lambda ctx: ctx is None or not ctx.revoked)
def update(guests: int) -> Receipt:
    """Change the number of guests"""
    effects.append("execute")
    return {"status": "completed", "text": f"Guests {guests}"}


model = SimpleNamespace(generate=generate, review=lambda *args, **kwargs: "accept")
chat = Agent(model)
actions = Agent(model, tools=[update], version="1")
keys = {
    "newThreadId": "new_thread_id",
    "threadId": "thread_id",
    "actionId": "action_id",
    "approvalTimeoutMs": "approval_timeout_ms",
    "maxSteps": "max_steps",
}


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
        if call == "skipReview":
            agent = Agent(model, tools=[update], version="1", reviewer=False)
            answer = await agent.run("Hello", **access)
            proposal = await agent.run("Change to four", **access)
            assert "execute" not in effects
            decision = await agent.run(action_id=proposal.action_id, action="approve", **access)
            return {
                "answer": answer.output,
                "requests": [answer.usage.requests, proposal.usage.requests],
                "status": proposal.status,
                "guests": proposal.changes["guests"],
                "decision": decision.status,
                "writes": effects.count("execute"),
            }
        if call == "revoke":
            context = SimpleNamespace(revoked=False)

            class Revoking(Account):
                async def save(self, key, data, added):
                    saved = await super().save(key, data, added)
                    if data["version"] + 1 == test["save"]:
                        context.revoked = True
                    return saved

            storage = Revoking(rows)
            with TestCase().assertRaises(PermissionError):
                pending_offer = await actions.run("Change to four", context=context, storage=storage)
                if test["save"] != 1:
                    await actions.run(
                        action_id=pending_offer.action_id, action="approve", context=context, storage=storage
                    )
            context.revoked = False
            saved = await actions.restore(next(iter(rows)), context=context, storage=storage)
            return {"restored": saved.status, "writes": effects.count("execute")}
        if call == "lost":

            class Unreliable(Account):
                async def save(self, key, data, added):
                    saved = await super().save(key, data, added)
                    if saved and data["version"] == 1:
                        raise RuntimeError("Lost receipt")
                    return saved

            with TestCase().assertRaisesRegex(RuntimeError, "Lost receipt"):
                await actions.run("Change to four", storage=Unreliable(rows), **options)
            saved = await actions.restore(options["new_thread_id"], **access)
            assert saved.output == "Guests 4"
            with TestCase().assertRaises(AgentError) as duplicate:
                await actions.run("Change to four", **access, **options)
            assert duplicate.exception.reason == "thread_conflict"
            return {"status": saved.status, "writes": effects.count("execute")}
        if call == "race":

            class RacingAccount(Account):
                async def load(self, key):
                    row = await super().load(key)
                    await asyncio.sleep(0)
                    return row

            questions = ["Table for four?", "Table for six?"]
            storage = RacingAccount(rows)
            results = await asyncio.gather(
                chat.run(questions[0], storage=storage, **options),
                chat.stream(questions[1], storage=storage, **options).result,
                return_exceptions=True,
            )
            key = options["new_thread_id"]
            winner = next(i for i, r in enumerate(results) if not isinstance(r, Exception))
            assert results[winner].thread_id == key and rows[key]["version"] == 1
            saved = await chat.restore(key, storage=storage)
            assert saved.history[0]["content"] == questions[winner]
            effects.clear()
            with TestCase().assertRaises(AgentError) as replay:
                await chat.run(questions[winner], storage=storage, **options)
            with TestCase().assertRaises(AgentError) as foreign:
                await chat.restore(key, storage=Account({}))
            assert replay.exception.reason == foreign.exception.reason == "thread_conflict" and not effects
            return sorted(r.reason if isinstance(r, AgentError) else r.status for r in results)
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
