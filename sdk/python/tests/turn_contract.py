"""Replay synthetic inputs through the installed wheel, without access to expected results."""

import asyncio
import json
import re
import sys
import uuid
from contextlib import nullcontext
from unittest.mock import patch

from agent_inside import Agent, Metered, ToolKind, tool
from test_journeys import Stock, quote
from thread_store import PendingJournal, action_thread, memory_store


async def observe(case):
    name = case["id"]
    script = case["script"]
    trace, prompts, events = [], [], []
    allowed = True

    class Model:
        def classify(self, question):
            trace.append("classify")
            return Metered({"classification": {"choice": "routine", "confidence": 1}}, 2)

        def generate(self, question, **request):
            trace.append("generate")
            if len(prompts) >= len(script):
                raise AssertionError(f"{name}: unexpected generation for {question!r}")
            step = script[len(prompts)]
            prompts.append((question, request))
            value = {"calls": [dict(name=step["name"], args=step["args"])]} if "name" in step else step
            return Metered(value, 67)

        def review(self, question, proposal, **request):
            nonlocal allowed
            trace.append(["review", proposal.get("name", "answer"), proposal.get("args", {})])
            if case.get("revokeOnReview"):
                allowed = False
            return Metered(script[len(prompts) - 1].get("verdict", "accept"), 2)

    model = Model()
    if "limits" in case or "budget" in case:
        options = {
            group: {re.sub("[A-Z]", lambda m: "_" + m[0].lower(), k): v for k, v in values.items()}
            for group, values in case.items()
            if group in ("limits", "budget")
        }
        turn = await Agent(model).run("count", **options)
        return dict(status=turn.status, code=turn.error_code, trace=trace, tokens=turn.usage.total_tokens)
    if "storage" in case:
        agent = Agent(model)
        if case.get("storage") != "local":
            agent = agent.threads(memory_store())
        thread = agent.thread(scope="owner")
        if name.startswith("lifecycle-"):
            failed = await thread.run("count", limits={"max_tokens": 0})
            reopen = await agent.thread(scope="owner", id=thread.id).run("retry")
            missing = await agent.thread(scope="owner", id=str(uuid.uuid4())).run("retry")
            saved = await thread.run("count")
            foreign = await agent.thread(scope="other", id=thread.id).run("repeat")
            return dict(
                failed=failed.error_code,
                reopen=reopen.error_code,
                missing=missing.error_code,
                saved=saved.status,
                foreign=foreign.error_code,
                trace=trace,
                tokens=saved.usage.total_tokens,
            )
        turn = await thread.run("count", output=Stock)
        follow = await agent.thread(scope="owner", id=thread.id).run("repeat")
        history = [[role, value] for row in prompts[1][1]["history"] for role, value in row.items()]
        history.append(["user", prompts[1][0]])
        return dict(
            status=turn.status,
            output=turn.output,
            history=history,
            reply=follow.text,
            trace=trace,
            tokens=[turn.usage.total_tokens, follow.usage.total_tokens],
        )
    if name == "default-steps":

        def tables(guests: int):
            trace.append("executed")

        turn = await Agent(model, tools=[tables]).run("find seats")
        return dict(status=turn.status, code=turn.error_code, trace=trace, tokens=turn.usage.total_tokens)
    if name in ("repair", "revoked"):

        def enabled(ctx):
            trace.append(["enabled", allowed])
            return allowed

        @tool(kind=ToolKind.READ, enabled=enabled)
        def tables(guests: int):
            trace.append(["tables", guests])
            return "8 pm"

        def price(guests: int):
            trace.append(["price", guests])
            return 40

        tools = [tables, price] if name == "repair" else [tables]
        turn = await Agent(model, tools=tools).run("find seats and price for four", on_event=events.append)
        return dict(
            status=turn.status,
            code=turn.error_code,
            trace=trace,
            tokens=turn.usage.total_tokens,
            events=[{k: e[k] for k in ("type", "name", "stage") if k in e} for e in events],
            **({"reply": turn.text} if name == "repair" else {}),
        )

    writes = []

    def preview(guests: int, *, context):
        trace.append(["preview", guests])
        return quote(guests, context=context)

    @tool(kind=ToolKind.ACTION, enabled=lambda _: allowed, preview=preview)
    def update(guests: int, *, expected_version):
        trace.append(["execute", guests, expected_version])
        writes.append(guests)
        return "saved"

    context = dict(revision="v1")
    if name == "expiry-during-save":
        with patch("time.time_ns", return_value=1_000_000_000) as clock:

            class SlowJournal(PendingJournal):
                def pending(self, record):
                    saved = super().pending(record)
                    clock.return_value += 10**18
                    return saved

            thread = action_thread(model, [update], store=memory_store(SlowJournal))
            pending = await thread.run("change", context=context)
        return dict(
            status=pending.status,
            code=pending.error_code,
            trace=trace,
            tokens=pending.usage.total_tokens,
            calls=[call["tokens"] for call in pending.usage.calls],
            interrupted=pending.interrupt is not None,
            writes=writes,
        )
    thread = action_thread(model, [update])
    pending = await thread.run("change", context=context)
    if case.get("revokeOnReview"):
        return dict(
            status=pending.status,
            code=pending.error_code,
            trace=trace,
            tokens=pending.usage.total_tokens,
            writes=writes,
        )
    if pending.status != "interrupted" or writes:
        raise AssertionError("Expected approval before any write")
    tokens = [pending.usage.total_tokens]
    trace.append("interrupted")
    recovery = {}
    if name == "approve":
        restored = await thread.recover(pending.run_id, context=context)
        if writes or restored.interrupt != pending.interrupt:
            raise AssertionError("Recovery must return the same preview without executing it")
        recovery = dict(recovered=restored.status)
    if name == "discard" and not await thread.discard(pending.run_id):
        raise AssertionError("Expected discard to clear the pending approval")
    clock = (
        patch("time.time_ns", return_value=pending.interrupt.expires_at * 1_000_000)
        if name == "expiry"
        else nullcontext()
    )
    with clock:
        decision = dict(interrupt_id=pending.interrupt.id, approved=name != "decline", context=context)
        turn = await thread.resume(**decision)
    tokens.append(turn.usage.total_tokens)
    if name in ("expiry", "discard"):
        return dict(status=turn.status, code=turn.error_code, writes=writes, trace=trace, tokens=tokens)
    if name not in ("approve", "decline"):
        raise AssertionError(name)
    replayed = await thread.resume(**decision)
    tokens.append(replayed.usage.total_tokens)
    return dict(status=turn.status, replay=replayed.status, writes=writes, trace=trace, tokens=tokens, **recovery)


async def main():
    print(json.dumps([dict(id=case["id"], result=await observe(case)) for case in json.load(sys.stdin)]))


if __name__ == "__main__":
    asyncio.run(main())
