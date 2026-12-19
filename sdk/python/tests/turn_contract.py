"""Observe public wheel behavior. The cross-SDK runner owns the assertions."""

import asyncio
import json
import re
import sys
from contextlib import nullcontext
from unittest.mock import patch

from agent_inside import Agent
from test_journeys import Model, Stock, update
from thread_store import action_thread, memory_store


async def observe(case):
    name = case["id"]
    if "limits" in case or "budget" in case:
        model = Model()
        options = {
            group: {re.sub("[A-Z]", lambda m: "_" + m[0].lower(), k): v for k, v in values.items()}
            for group, values in case.items()
            if group != "id"
        }
        turn = await Agent(model).run("count", **options)
        return dict(status=turn.status, code=turn.error_code, calls=len(model.requests))
    if name == "typed":
        answer = json.dumps(case["answer"], separators=(",", ":"))
        model = Model({"text": answer}, {"text": "four"})
        agent = Agent(model).threads(memory_store())
        thread = agent.thread(scope="owner")
        turn = await thread.run("count", output=Stock)
        await agent.thread(scope="owner", id=thread.id).run("repeat")
        return dict(
            status=turn.status,
            output=turn.output,
            remembered=model.requests[1]["history"] == [{"user": "count", "assistant": answer}],
        )

    writes = []
    context = dict(writes=writes, revision="v1")
    thread = action_thread(Model({"calls": [{"name": "update", "args": {"guests": 4}}]}, {"text": "saved"}), [update])
    pending = await thread.run("change", context=context)
    if pending.status != "interrupted" or writes:
        raise AssertionError("Expected approval before any write")
    if name == "discard" and not await thread.discard(pending.run_id):
        raise AssertionError("Expected discard to clear the pending approval")
    clock = (
        patch("time.time_ns", return_value=pending.interrupt.expires_at * 1_000_000)
        if name == "expiry"
        else nullcontext()
    )
    with clock:
        try:
            turn = await thread.resume(interrupt_id=pending.interrupt.id, approved=name != "decline", context=context)
        except ValueError as error:
            return dict(
                rejected=(name == "expiry" and "expired" in str(error))
                or (name == "discard" and "matching" in str(error)),
                writes=writes,
            )
    if name not in ("approve", "decline"):
        raise AssertionError(name)
    return dict(status=turn.status, writes=writes)


async def main():
    print(json.dumps([dict(id=case["id"], **await observe(case)) for case in json.load(sys.stdin)]))


if __name__ == "__main__":
    asyncio.run(main())
