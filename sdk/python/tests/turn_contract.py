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
            return Metered(value, None if name == "unmetered" else 67)

        def review(self, question, proposal, **request):
            nonlocal allowed
            trace.append(["review", proposal.get("name", "answer"), proposal.get("args", {})])
            if case.get("revokeOnReview"):
                allowed = False
            return Metered(script[len(prompts) - 1].get("verdict", "accept"), 2)

    model = Model()
    if name == "concurrent":
        agent = Agent(model)
        turns = await asyncio.gather(
            *(
                agent.run("count", context={"user": user}, limits={"token_budget": cap})
                for user, cap in [("alice", 100), ("alice", 0), ("bob", 100)]
            )
        )
        return dict(
            statuses=[t.status for t in turns], tokens=[t.usage.total_tokens for t in turns], calls=len(prompts)
        )
    if "limits" in case:
        limits = {re.sub("[A-Z]", lambda m: "_" + m[0].lower(), k): v for k, v in case.get("limits", {}).items()}

        def update(guests: int):
            trace.append("executed")

        turn = await Agent(model, tools=[update] if name == "unmetered" else []).run("count", limits=limits)
        return dict(status=turn.status, code=turn.error_code, trace=trace, tokens=turn.usage.total_tokens)
    if "storage" in case:
        agent = Agent(model)
        if case.get("storage") != "local":
            agent = agent.threads(memory_store())
        thread = agent.thread()
        if name.startswith("lifecycle-"):
            failed = await thread.run("count", limits={"token_budget": 0})
            reopen = await agent.thread(id=thread.id).run("retry")
            missing = await agent.thread(id=str(uuid.uuid4())).run("retry")
            saved = await thread.run("count")
            other = Agent(model)
            if case.get("storage") != "local":
                other = other.threads(memory_store())
            foreign = await other.thread(id=thread.id).run("repeat")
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
        follow = await agent.thread(id=thread.id).run("repeat")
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
        proposal = quote(guests, context=context)
        proposal["changes"]["totalJPY"] = {"after": context["price"]}
        return proposal

    @tool(kind=ToolKind.ACTION, enabled=lambda _: allowed, preview=preview, preview_in_chat=True)
    def update(guests: int, *, expected_version):
        trace.append(["execute", guests, expected_version])
        writes.append(guests)
        if name == "lost-response":
            raise ConnectionError("connection lost")
        return "saved"

    context = dict(revision="v1", price=1200)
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
    store = memory_store()
    thread = action_thread(model, [update], store=store)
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
    if await thread.pending(context=context) != pending.interrupt or writes:
        raise AssertionError("Inspection must reproduce the offer without dispatch")
    trace.append("interrupted")
    recovery = {}
    if name == "approve":
        restored = await thread.recover(pending.run_id, context=context, limits={"token_budget": 0})
        if writes or restored.interrupt != pending.interrupt:
            raise AssertionError("Recovery must return the same preview without executing it")
        recovery = dict(recovered=restored.status)
    if name == "replace-expired":
        reopened = Agent(model, tools=[update]).threads(store, version="1").thread(id=thread.id)
        deadline = pending.interrupt.expires_at
        with patch("agent_inside._journal._now_ms", return_value=deadline - 1) as clock:
            before = await reopened.run("hello", context=context)
            clock.return_value = deadline
            following = await reopened.run("hello", context=context)
            stale = await reopened.resume(interrupt_id=pending.interrupt.id, approved=True, context=context)
        tokens.extend(turn.usage.total_tokens for turn in (before, following, stale))
        return dict(
            before=before.error_code,
            status=following.status,
            stale=stale.error_code,
            writes=writes,
            trace=trace,
            tokens=tokens,
        )
    if name == "changed-price":
        context["price"] = 1500
    if name == "discard" and not await thread.discard(pending.run_id):
        raise AssertionError("Expected discard to clear the pending approval")
    clock = (
        patch("time.time_ns", return_value=pending.interrupt.expires_at * 1_000_000)
        if name == "expiry"
        else nullcontext()
    )
    with clock:
        if name in ("expiry", "discard") and await thread.pending(context=context) is not None:
            raise AssertionError("Expired or discarded approvals must be hidden")
        decision = dict(interrupt_id=pending.interrupt.id, approved=name != "decline", context=context)
        if name == "lost-response":

            def reconcile(call):
                trace.append("reconcile")
                return {"status": "completed" if len(writes) == 1 else "unknown", "text": "saved"}

            store.journals[thread.id, pending.run_id].reconcile = reconcile
            try:
                await thread.resume(**decision, limits={"token_budget": 0})
            except ConnectionError as error:
                tokens.append(error.usage.total_tokens)
            else:
                raise AssertionError("Expected original application exception")
            restarted = Agent(model, tools=[update]).threads(store, version="1").thread(id=thread.id)
            if await restarted.pending(context=context) != {
                "status": "outcome_unknown",
                "interrupt_id": pending.interrupt.id,
            }:
                raise AssertionError("A claim cannot be displayed as a new decision")
            recovered = await restarted.recover(pending.run_id, limits={"token_budget": 0}, context=context)
            tokens.append(recovered.usage.total_tokens)
            return dict(status=recovered.status, writes=writes, trace=trace, tokens=tokens)
        turn = await thread.resume(**decision, limits={"token_budget": 0})
    tokens.append(turn.usage.total_tokens)
    if name == "changed-price":
        return dict(
            status=turn.status,
            newApproval=turn.interrupt.id != pending.interrupt.id,
            price=turn.interrupt.preview["changes"]["totalJPY"]["after"],
            writes=writes,
            trace=trace,
            tokens=tokens,
        )
    if name in ("expiry", "discard"):
        return dict(status=turn.status, code=turn.error_code, writes=writes, trace=trace, tokens=tokens)
    if await thread.pending(context=context) is not None:
        raise AssertionError("Resolved approval must disappear")
    if name not in ("approve", "decline"):
        raise AssertionError(name)
    replayed = await thread.resume(**decision, limits={"token_budget": 0})
    tokens.append(replayed.usage.total_tokens)
    return dict(status=turn.status, replay=replayed.status, writes=writes, trace=trace, tokens=tokens, **recovery)


async def main():
    print(json.dumps([dict(id=case["id"], result=await observe(case)) for case in json.load(sys.stdin)]))


if __name__ == "__main__":
    asyncio.run(main())
