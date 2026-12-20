"""Offline journeys against the installed Python wheel."""

import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from copy import deepcopy
from pathlib import Path
from typing import TypedDict
from unittest.mock import patch

from agent_inside import Agent, Metered, ToolKind, tool
from thread_store import PendingJournal, action_thread, memory_store


class Stock(TypedDict):
    count: int


class Model:
    def __init__(self, *steps):
        self.steps = iter(steps)
        self.requests = []

    def generate(self, question, **request):
        self.requests.append(request)
        return next(self.steps)

    def review(self, question, proposal, **kw):
        return "accept"


def quote(guests: int, *, context):
    return {
        "revision": context["revision"],
        "summary": "Change seats",
        "changes": {"guests": {"after": guests}},
    }


@tool(
    kind=ToolKind.ACTION,
    enabled=lambda ctx: ctx.get("edit", True),
    preview=quote,
    preview_in_chat=True,
)
def update(guests: int, *, expected_version, context, idempotency_key):
    context.setdefault("keys", []).append(idempotency_key)
    assert expected_version == context["revision"]
    context["writes"].append(guests)
    return "saved"


class Journeys(unittest.IsolatedAsyncioTestCase):
    async def test_one_catalog_preserves_tool_roles(self):
        @tool(kind=ToolKind.ACTION)
        def write(*, expected_version):
            self.fail("unapproved write")

        @tool(kind=ToolKind.PROPOSAL)
        def draft(guests: int):
            self.fail("draft dispatched")

        def lookup():
            return "ok"

        tools = [write, lookup, draft]
        call = {"name": "draft", "args": {"guests": 3}}
        model = Model({"calls": [call]})
        result = await action_thread(model, tools).run("draft")
        self.assertEqual(
            {name: spec["kind"] for name, spec in model.requests[0]["tools"].items()},
            {"write": "action", "lookup": "read", "draft": "proposal"},
        )
        self.assertEqual(result.proposal, call)
        self.assertEqual(result.status, "interrupted")
        with self.assertRaisesRegex(TypeError, "one tool role"):
            tool(kind=ToolKind.READ)(write)

    async def test_undeclared_booking_requires_clarification(self):
        model = Model(
            {"calls": [{"name": "update", "args": {"guests": 3, "booking": "B"}}]},
            {"text": "Booking updated.", "reply": "question"},
        )
        ctx = dict(revision="v1", view=False, writes=[])
        result = await action_thread(model, [update]).run("Change B", context=ctx)
        self.assertIsNone(result.output)
        self.assertEqual(result.text, "No action taken. Could you clarify your request?")
        self.assertEqual(len(model.requests), 1)
        self.assertFalse(ctx["writes"])

    async def test_first_pending_interruption(self):
        for committed in (False, True):
            store = memory_store()
            agent = Agent(
                Model({"calls": [{"name": "update", "args": {"guests": 4}}]}),
                tools=[update],
            ).threads(store, version="1")
            thread = agent.thread(scope="owner")
            journal = PendingJournal()
            store.journals["owner", thread.id, "first"] = journal
            ctx = dict(revision="v1", view=False, writes=[])

            def interrupted(record):
                if committed:
                    journal.saved = record
                raise ConnectionError

            with patch.object(journal, "pending", interrupted), self.assertRaises(ConnectionError):
                await thread.run("change", run_id="first", context=ctx)
            current = Agent(
                Model({"text": "hi"}),
                tools=[update],
            ).threads(store, version="2")
            ctx["edit"] = False
            resumed = current.thread(id=thread.id, scope="owner")
            if committed:
                with patch.dict(journal.saved, question="different"):
                    self.assertFalse(await resumed.discard("first"))
                denied = await resumed.recover("first", context=ctx)
                self.assertEqual(denied.error_code, "thread_conflict")
            self.assertTrue(await resumed.discard("first"))
            self.assertEqual(journal.saved["state"], "cancelled")
            self.assertFalse(ctx["writes"])
            self.assertEqual((await resumed.run("hello", context=ctx)).text, "hi")

    async def test_contract_change_rejects_consent_even_with_the_same_preview(self):
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/approval.v1.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        change = data["contractChange"]
        model = Model({"calls": [{"name": "update", "args": {"guests": data["input"]["guests"]}}]})
        store = memory_store()
        thread = Agent(model, tools=[update]).threads(store, version=change["before"]).thread(scope="owner")
        ctx = dict(revision=data["initialPreview"]["revision"], writes=[])
        first = await thread.run("change", context=ctx)
        current = Agent(Model({"text": "ok"}), tools=[update]).threads(store, version=change["after"])
        resumed = current.thread(id=thread.id, scope="owner")
        result = await resumed.resume(interrupt_id=first.interrupt.id, approved=True, context=ctx)
        self.assertEqual(len(ctx["writes"]), change["writeCount"])
        self.assertEqual(result.error_code, change["errorCode"])
        declined = await resumed.resume(interrupt_id=first.interrupt.id, approved=False, context=ctx)
        self.assertEqual(declined.finish_reason, "completed")
        self.assertEqual(store.journals["owner", thread.id, first.run_id].saved["state"], "declined")
        next_turn = await resumed.run("hello", context=ctx)
        self.assertEqual(next_turn.text, "ok")
        self.assertEqual(len(ctx["writes"]), change["writeCount"])

    async def test_only_an_explicit_decision_can_approve_the_current_preview(self):
        store = memory_store()
        agent = Agent(
            Model({"calls": [{"name": "update", "args": {"guests": 4}}]}),
            tools=[update],
        ).threads(store, version="1")
        thread = agent.thread(scope="owner")
        ctx = dict(revision="v1", view=False, writes=[])
        first = await thread.run("change", context=ctx)
        journal = store.journals["owner", thread.id, first.run_id]
        ctx["revision"] = "v2"
        with patch.object(journal, "pending", side_effect=AssertionError("recovery rewrote the pending quote")):
            recovered = await thread.recover(first.run_id, context=ctx)
        self.assertEqual(recovered.finish_reason, "confirmation_required")
        self.assertEqual(first.interrupt, recovered.interrupt)
        changed = await thread.resume(interrupt_id=first.interrupt.id, approved=True, context=ctx)
        self.assertEqual(changed.finish_reason, "confirmation_required")
        self.assertNotEqual(first.interrupt.id, changed.interrupt.id)
        with self.assertRaises(ValueError):
            await thread.resume(interrupt_id=changed.interrupt.id, approved=1, context=ctx)
        with patch.object(thread, "_save", side_effect=ConnectionError), self.assertRaises(ConnectionError):
            await thread.resume(interrupt_id=changed.interrupt.id, approved=False, context=ctx)
        self.assertEqual(journal.saved["state"], "declined")
        denied = await thread.resume(interrupt_id=changed.interrupt.id, approved=True, context=ctx)
        self.assertEqual(denied.error_code, "thread_conflict")
        result = await thread.resume(interrupt_id=changed.interrupt.id, approved=False, context=ctx)
        self.assertEqual(result.finish_reason, "completed")
        self.assertFalse(ctx["writes"])

    async def test_thread_store_owns_versioned_approval_journal(self):
        store = memory_store()
        journals = store.journals

        change = {"calls": [{"name": "update", "args": {"guests": 4}}]}
        model = Model(change, change, change)
        base = Agent(model, tools=[update])
        agent = base.threads(store, version="booking-v1")
        ctx = dict(revision="v1", writes=[])
        pending = await agent.thread(scope=["venue", "staff"]).run("change", context=ctx)
        self.assertEqual(pending.status, "interrupted")
        self.assertFalse(ctx["writes"])
        thread = agent.thread(id=pending.thread_id, scope=["venue", "staff"])
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True, context=ctx)
        self.assertEqual(result.status, "completed")
        self.assertEqual(len(journals), 1)
        self.assertEqual(ctx["keys"], [pending.run_id])
        self.assertEqual(ctx["writes"], [4])
        await thread.resume(interrupt_id=pending.interrupt.id, approved=True, context=ctx)
        self.assertEqual(ctx["writes"], [4])
        for discard in (False, True):
            pending = await thread.run("change", context=ctx)
            if discard:
                self.assertTrue(await thread.discard(pending.run_id))
            else:
                await thread.resume(interrupt_id=pending.interrupt.id, approved=False, context=ctx)
            self.assertEqual(
                journals[(("venue", "staff"), thread.id, pending.run_id)].saved["state"],
                "cancelled" if discard else "declined",
            )
        self.assertEqual(ctx["writes"], [4])
        with self.assertRaises(ValueError):
            await agent.run("unbound", context=ctx)
        with self.assertRaises(ValueError):
            base.threads(store, version=" ")
        with self.assertRaises(ValueError):
            await thread.run("invalid", run_id="", context=ctx)
        self.assertEqual(len(journals), 3)

    async def test_decisions_are_bound_to_one_conversation_even_for_identical_requests(self):
        change = {"calls": [{"name": "update", "args": {"guests": 4}}]}
        agent = Agent(Model(change, change), tools=[update]).threads(memory_store(), version="1")
        ctx = dict(revision="v1", writes=[])
        first = agent.thread(scope="staff")
        second = agent.thread(scope="staff")
        turns = [await t.run("change", run_id="same", context=ctx) for t in (first, second)]
        self.assertEqual(turns[0].interrupt.preview, turns[1].interrupt.preview)
        self.assertNotEqual(turns[0].interrupt.id, turns[1].interrupt.id)
        for approved in (True, False):
            denied = await second.resume(interrupt_id=turns[0].interrupt.id, approved=approved, context=ctx)
            self.assertEqual(denied.error_code, "invalid_request")
        self.assertEqual(ctx["writes"], [])
        ctx["edit"] = False
        denied = await second.resume(interrupt_id=turns[1].interrupt.id, approved=True, context=ctx)
        self.assertEqual(denied.error_code, "thread_not_found")
        self.assertEqual(ctx["writes"], [])
        ctx["edit"] = True
        await second.resume(interrupt_id=turns[1].interrupt.id, approved=True, context=ctx)
        self.assertEqual(ctx["writes"], [4])

    async def test_one_off_runs_do_not_evict_a_local_conversation(self):
        model = Model(*({"text": "ok"} for _ in range(103)))
        agent = Agent(model)
        thread = agent.thread()
        await thread.run("hello")
        for _ in range(101):
            self.assertIsNone((await agent.run("another")).thread_id)
        self.assertEqual((await agent.thread(id=thread.id).run("again")).text, "ok")
        self.assertEqual(model.requests[-1]["history"], [{"user": "hello", "assistant": "ok"}])

    async def test_returning_to_an_earlier_price_does_not_revive_an_old_decision(self):
        class Journal(PendingJournal):
            price = 1200

            def preview(self, name, args):
                return {"revision": "v1", "summary": "Reserve", "changes": {"totalJPY": {"after": self.price}}}

        charges = []

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            charges.append(journal.price)
            return "Reserved"

        journal = Journal()
        model = Model({"calls": [{"name": "reserve", "args": {}}]})
        thread = action_thread(model, [reserve], store=memory_store(lambda: journal))
        first = await thread.run("reserve")
        journal.price = 1500
        second = await thread.resume(interrupt_id=first.interrupt.id, approved=True)
        journal.price = 1200
        third = await thread.resume(interrupt_id=second.interrupt.id, approved=True)
        self.assertEqual(first.interrupt.preview, third.interrupt.preview)
        self.assertNotEqual(first.interrupt.id, third.interrupt.id)
        for old in (first, second):
            for decision in (False, True):
                denied = await thread.resume(interrupt_id=old.interrupt.id, approved=decision)
                self.assertEqual(denied.error_code, "invalid_request")
        self.assertEqual(charges, [])
        current = await thread.recover(third.run_id)
        self.assertEqual(current.interrupt, third.interrupt)
        await thread.resume(interrupt_id=current.interrupt.id, approved=True)
        self.assertEqual(charges, [1200])

    async def test_replace_pending(self):
        store = memory_store()
        agent = Agent(
            Model({"calls": [{"name": "update", "args": {"guests": 4}}]}),
            tools=[update],
        ).threads(store, version="1")
        ctx = dict(revision="v1", view=False, writes=[])
        thread = agent.thread(scope="owner")
        first = await thread.run("change", context=ctx)
        journal = store.journals["owner", thread.id, first.run_id]
        ctx["revision"] = "v2"
        with patch.object(journal, "pending", side_effect=ConnectionError), self.assertRaises(ConnectionError):
            await thread.resume(interrupt_id=first.interrupt.id, approved=True, context=ctx)
        self.assertEqual(journal.saved["previewResult"]["revision"], "v1")
        thread = agent.thread(id=thread.id, scope="owner")
        save = thread._save

        async def fail_after_replacement(row):
            if journal.saved["previewResult"]["revision"] == "v2":
                raise ConnectionError
            await save(row)

        with patch.object(thread, "_save", fail_after_replacement), self.assertRaises(ConnectionError):
            await thread.resume(interrupt_id=first.interrupt.id, approved=True, context=ctx)
        resumed = agent.thread(id=thread.id, scope="owner")
        with patch.dict(journal.saved["previewResult"], revision="other"):
            self.assertFalse(await resumed.discard(first.run_id))
            denied = await resumed.recover(first.run_id, context=ctx)
            self.assertEqual(denied.error_code, "thread_conflict")
        second = await resumed.recover(first.run_id, context=ctx)
        self.assertEqual(second.finish_reason, "confirmation_required")
        self.assertNotEqual(first.interrupt.id, second.interrupt.id)
        for approved in (True, False):
            denied = await resumed.resume(interrupt_id=first.interrupt.id, approved=approved, context=ctx)
            self.assertEqual(denied.error_code, "invalid_request")
        self.assertTrue(await resumed.discard(first.run_id))
        self.assertFalse(ctx["writes"])

    async def test_shared_reservations(self):
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/reservation.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        for case, expected in data["cases"].items():
            with self.subTest(case=case):
                await self.reservation(case, data, expected)

    async def reservation(self, case, data, expected):
        messages = data["messages"]
        bookings = deepcopy(data["initial"])
        previews, writes, confirmations = [], [], []

        def preview(booking: str, guests: int):
            current = bookings[booking]
            previews.append((booking, guests))
            if case == "stop-quote":
                raise asyncio.CancelledError()
            return dict(
                revision=f"{booking}-{current['version']}",
                summary=f"予約{booking} {current['date']}",
                changes={
                    "guests": {"before": current["guests"], "after": guests},
                    "totalJPY": {"before": current["totalJPY"], "after": 3500 + guests * 4000},
                },
            )

        @tool(kind=ToolKind.ACTION, preview=preview, preview_in_chat=True)
        def change(booking: str, guests: int, *, expected_version):
            current = bookings[booking]
            self.assertEqual(expected_version, f"{booking}-{current['version']}")
            writes.append((booking, guests))
            current.update(guests=guests, totalJPY=3500 + guests * 4000, version=current["version"] + 1)
            if case == "lost":
                raise ConnectionError()
            if case == "stop-after":
                raise asyncio.CancelledError()
            return "saved"

        class Journal(PendingJournal):
            def pending(self, record):
                confirmations.append(record["previewResult"])
                return super().pending(record)

            def claim(self, record):
                if case == "stop-before":
                    raise asyncio.CancelledError()
                self.saved = record
                return dict(claimed=record, authorized=True, valid=True, revision="A-1")

            def reconcile(self, call):
                if not writes:
                    return dict(status="unknown")
                booking, guests = writes[0]
                return dict(status="completed", text=f"予約{booking}は{guests}人に変更済みです。")

        def call(name, guests):
            return {"calls": [{"name": name, "args": {"booking": "A", "guests": guests}}]}

        model = Model(
            call("preview_change", 4),
            {"text": "19,500円"},
            call("preview_change", 3),
            {"text": "15,500円"},
            call("change", 3),
        )
        if case == "ambiguous":
            model = Model({"text": "どの予約ですか？"})
        store = memory_store(Journal)
        agent = Agent(model, tools=[change]).threads(store, version="1")
        thread = agent.thread(scope="shop")
        if case == "ambiguous":
            self.assertEqual((await thread.run(messages["ambiguous"])).text, "どの予約ですか？")
            self.assertFalse(previews)
        elif case == "stop-quote":
            with self.assertRaises(asyncio.CancelledError):
                await thread.run(messages["first"])
            self.assertEqual(previews, [("A", 4)])
        else:
            for key, price in [("first", "19,500円"), ("next", "15,500円")]:
                self.assertEqual((await thread.run(messages[key])).text, price)
                if case == "restart":
                    agent = Agent(model, tools=[change]).threads(store, version="1")
                if case in ("restart", "reconnect"):
                    thread = agent.thread(id=thread.id, scope="shop")
            self.assertEqual(previews, [("A", 4), ("A", 3)])
            self.assertFalse(confirmations)
            self.assertFalse(writes)
            self.assertNotIn("A-1", str(model.requests))
            self.assertIn("call change directly", model.requests[0]["tools"]["preview_change"]["description"])
            pending = await thread.run(messages["confirm"])
            prior = [
                {"user": messages["first"], "assistant": "19,500円"},
                {"user": messages["next"], "assistant": "15,500円"},
            ]
            self.assertEqual(model.requests[2]["history"], prior[:1])
            self.assertEqual(model.requests[4]["history"], prior)
            self.assertEqual(pending.finish_reason, "confirmation_required")
            self.assertFalse(writes)
            self.assertEqual(confirmations[0]["summary"], "予約A 2026-12-24")
            self.assertEqual(confirmations[0]["changes"]["guests"], {"before": 2, "after": 3})
            self.assertEqual(confirmations[0]["changes"]["totalJPY"], {"before": 11500, "after": 15500})
            approved = Agent(None, tools=[change]).threads(store, version="1").thread(id=thread.id, scope="shop")
            if case == "withdraw":
                denied = await thread.run(messages["withdraw"])
                self.assertEqual(denied.error_code, "thread_conflict")
            if case in ("stop-before", "stop-after", "lost"):
                with self.assertRaises(ConnectionError if case == "lost" else asyncio.CancelledError):
                    await approved.resume(interrupt_id=pending.interrupt.id, approved=True)
            if case in ("withdraw", "stop-before"):
                declined = await thread.resume(interrupt_id=pending.interrupt.id, approved=False)
                self.assertEqual(declined.status, "completed")
            else:
                result = (
                    await approved.recover(pending.run_id)
                    if case in ("lost", "stop-after")
                    else await approved.resume(interrupt_id=pending.interrupt.id, approved=True)
                )
                if case in ("lost", "stop-after"):
                    self.assertEqual(result.text, "予約Aは3人に変更済みです。")
                else:
                    self.assertEqual(result.text, "saved")
            # A lost response after the store committed must not re-run the handler.
            accepted = case not in ("withdraw", "stop-before")
            reopened = agent.thread(id=thread.id, scope="shop")
            replay = await reopened.resume(interrupt_id=pending.interrupt.id, approved=accepted)
            self.assertEqual(replay.text, "Action completed." if accepted else "Action declined. No action taken.")
            self.assertEqual(replay.run_id, pending.run_id)
            denied = await reopened.resume(interrupt_id=pending.interrupt.id, approved=not accepted)
            self.assertEqual(denied.error_code, "invalid_request")
            if case == "stop-after":
                # A late withdrawal cannot undo a committed change. Echo only
                # what the next generation actually received after recovery.
                class FollowUp(Model):
                    def generate(self, question, *, history, **kwargs):
                        return {"text": history[-1]["assistant"]}

                resumed = (
                    Agent(FollowUp(), tools=[change]).threads(store, version="1").thread(id=thread.id, scope="shop")
                )
                reply = await resumed.run(messages["withdraw"])
                self.assertEqual(reply.text, "予約Aは3人に変更済みです。")
            denied = await approved.recover(pending.run_id)
            self.assertEqual(denied.error_code, "thread_conflict")
        self.assertEqual(len(confirmations), expected["confirmations"])
        self.assertEqual(writes, [("A", 3)] * expected["writes"])
        target = data["updated"] if expected["writes"] else data["initial"]["A"]
        self.assertEqual(bookings, {"A": target, "B": data["initial"]["B"]})

    async def test_checkpoint_is_corrected_before_consuming_steering(self):
        store = memory_store()
        thread = Agent(Model({"text": "four"}, {"text": "three"})).threads(store, version="1").thread(scope="shop")
        seen = []

        class Queue(list):
            def peek(self):
                return self[0] if self else None

            def ack(self, text):
                seen.append(store.records["shop", thread.id]["checkpoint"]["question"])
                self.pop(0)

        await thread.run("four", steering=Queue(["actually three"]))
        self.assertEqual(seen, ["four\nactually three"])

    async def test_owner_can_withdraw_after_access_or_contract_changes(self):
        for version, allowed in [("1", False), ("2", True)]:
            with self.subTest(version=version, allowed=allowed):
                store = memory_store()
                model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
                agent = Agent(
                    model,
                    tools=[update],
                ).threads(store, version="1")
                thread = agent.thread(scope="owner")
                ctx = dict(revision="v1", view=False, writes=[])
                pending = await thread.run("change", context=ctx)
                journal = store.journals["owner", thread.id, pending.run_id]
                self.assertEqual(pending.finish_reason, "confirmation_required")
                current = Agent(
                    Model({"text": "hello"}),
                    tools=[update],
                ).threads(store, version=version)
                self.assertFalse(await current.thread(id=thread.id, scope="other").discard(pending.run_id))
                ctx["edit"] = allowed
                same = current.thread(id=thread.id, scope="owner")
                if allowed:
                    self.assertEqual((await same.recover(pending.run_id, context=ctx)).finish_reason, "thread_conflict")
                else:
                    denied = await same.recover(pending.run_id, context=ctx)
                    self.assertEqual(denied.error_code, "thread_not_found")
                self.assertFalse(await same.discard("wrong"))
                with patch.object(journal, "cancel", return_value=False):
                    self.assertFalse(await same.discard(pending.run_id))
                with patch.object(same, "_save", side_effect=ConnectionError), self.assertRaises(ConnectionError):
                    await same.discard(pending.run_id)
                same = current.thread(id=thread.id, scope="owner")
                with patch.object(journal, "cancel", side_effect=AssertionError("already cancelled")):
                    with patch.dict(journal.saved, question="other"):
                        self.assertFalse(await same.discard(pending.run_id))
                    self.assertTrue(await same.discard(pending.run_id))
                self.assertEqual(journal.saved["state"], "cancelled")
                denied = await thread.recover(pending.run_id, context=ctx)
                self.assertEqual(denied.error_code, "thread_conflict")
                reply = await same.run("hello", context=ctx)
                self.assertEqual(reply.text, "hello")
                self.assertFalse(ctx["writes"])

    async def test_durable_checkpoint_and_discard(self):
        store = memory_store()

        agent = Agent(
            Model({"calls": [{"name": "update", "args": {"guests": 4}}]}),
            tools=[update],
        ).threads(store, version="1")
        ctx = dict(revision="v1", view=False, writes=[])
        thread = agent.thread(scope="tenant")
        result = await thread.run("change", context=ctx)
        journal = store.journals["tenant", thread.id, result.run_id]
        self.assertEqual(result.status, "interrupted")
        resumed = agent.thread(id=thread.id, scope="tenant")
        denied = agent.thread(id=thread.id, scope="other")
        denied = await denied.recover(result.run_id, context=ctx)
        self.assertEqual(denied.error_code, "thread_not_found")
        paused = await resumed.recover(result.run_id, limits={"token_budget": 0}, context=ctx)
        self.assertEqual(paused.status, "interrupted")
        self.assertEqual(paused.interrupt, result.interrupt)
        self.assertEqual(paused.usage.total_tokens, 0)
        self.assertFalse(await resumed.discard("stale"))
        original = deepcopy(journal.saved)
        journal.saved["previewResult"]["revision"] = "other"
        self.assertFalse(await resumed.discard(result.run_id))
        journal.saved = {**original, "state": "claimed"}
        self.assertFalse(await resumed.discard(result.run_id))
        journal.saved = original
        self.assertTrue(await resumed.discard(result.run_id))
        self.assertEqual(journal.saved["state"], "cancelled")
        denied = await resumed.resume(interrupt_id=result.interrupt.id, approved=True, context=ctx)
        self.assertEqual(denied.error_code, "invalid_request")
        self.assertEqual(ctx["writes"], [])

        # Crashing before a proposal must not force the user to try again.
        class Offline(Model):
            def generate(self, *args, **kwargs):
                raise ConnectionError()

        unused = Agent(
            Offline(),
            tools=[update],
        ).threads(store, version="1")
        new = unused.thread(scope="tenant")
        with self.assertRaises(ConnectionError):
            await new.run("four", run_id="offline", context=ctx)
        journal = store.journals["tenant", new.id, "offline"]
        with patch.object(new, "_save", side_effect=ConnectionError), self.assertRaises(ConnectionError):
            await new.discard("offline")
        new = unused.thread(id=new.id, scope="tenant")
        with patch.dict(journal.saved, question="other"):
            self.assertFalse(await new.discard("offline"))
        self.assertTrue(await new.discard("offline"))
        denied = await new.recover("offline", context=ctx)
        self.assertEqual(denied.error_code, "thread_conflict")

        # A separate operation loses its reply after the durable claim.
        @tool(
            kind=ToolKind.ACTION,
            preview=quote,
            preview_in_chat=True,
            to_model_output=lambda receipt: receipt.split(":")[0],
        )
        def change(guests: int, *, expected_version, context):
            context["writes"].append(guests)
            raise ConnectionError()

        request = {"calls": [{"name": "change", "args": {"guests": 3}}]}
        first = Agent(
            Model(request),
            tools=[change],
        ).threads(store, version="1")
        current = first.thread(scope="tenant")
        pending = await current.run("change", context=ctx)
        run_id = pending.run_id

        journal = store.journals["tenant", current.id, run_id]
        journal.reconcile = lambda call: {"status": "completed", "text": "saved:private"}
        fresh = Agent(None, tools=[change]).threads(store, version="1")
        journal.loads = 0
        with self.assertRaises(ConnectionError):
            await fresh.thread(id=current.id, scope="tenant").resume(
                interrupt_id=pending.interrupt.id, approved=True, context=ctx
            )
        self.assertEqual(journal.loads, 1)
        restarted = fresh.thread(id=current.id, scope="tenant")
        self.assertFalse(await restarted.discard(run_id))
        self.assertEqual((await restarted.recover(run_id, context=ctx)).text, "saved")
        self.assertEqual(ctx["writes"], [3])

    async def test_failed_history_save_keeps_model_usage(self):
        model = Model(Metered({"text": "done"}, 5))
        thread = Agent(model).threads(memory_store(), version="1").thread(scope="user")
        save = thread._save

        async def fail_after_generation(row):
            if model.requests:
                raise ConnectionError("save failed")
            await save(row)

        thread._save = fail_after_generation
        with self.assertRaisesRegex(ConnectionError, "save failed") as failed:
            await thread.run("stock", run_id="first", limits={"token_budget": 20})
        self.assertEqual(failed.exception.usage.total_tokens, 5)

    async def test_commit_failure_keeps_model_usage(self):
        store = memory_store()

        @asynccontextmanager
        async def broken_commit(scope, key):
            async with store(scope, key) as row:
                yield row
                raise ConnectionError("commit failed")

        model = Model(Metered({"text": "done"}, 5))
        thread = Agent(model).threads(broken_commit).thread(scope="user")
        with self.assertRaisesRegex(ConnectionError, "commit failed") as failed:
            await thread.run("stock", limits={"token_budget": 20})
        self.assertEqual(failed.exception.usage.total_tokens, 5)

    async def test_read_checkpoint_can_be_discarded_after_a_limited_run(self):
        class Offline(Model):
            def generate(self, *args, **kwargs):
                raise ConnectionError()

        store = memory_store()
        thread = Agent(Offline()).threads(store, version="1").thread(scope="user")
        with self.assertRaises(ConnectionError):
            await thread.run("stock", run_id="first", limits={"token_budget": 10})
        resumed = Agent(Model({"text": "free"})).threads(store, version="1").thread(id=thread.id, scope="user")

        self.assertTrue(await resumed.discard("first"))

    async def test_public_receipt(self):
        @tool(kind=ToolKind.ACTION, to_model_output=lambda receipt: receipt["public"])
        def reserve(*, expected_version):
            return {"public": "reserved", "private": "internal"}

        model = Model({"calls": [{"name": "reserve", "args": {}}]})
        thread = action_thread(model, [reserve])
        pending = await thread.run("reserve")
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.text, "reserved")
        self.assertNotIn("internal", str(result.trace))

    async def test_resume_read_after_restart(self):
        store = memory_store()

        class Offline(Model):
            def generate(self, *args, **kwargs):
                raise ConnectionError()

        thread = Agent(Offline()).threads(store, version="1").thread(scope="staff")
        with self.assertRaises(ConnectionError):
            await thread.run("count", run_id="one")
        model = Model({"text": "12"}, {"text": "again 12"})
        agent = Agent(model).threads(store, version="1")
        fresh = agent.thread(id=thread.id, scope="staff")
        result = await fresh.recover("one")
        self.assertEqual(result.text, "12")
        self.assertEqual(result.run_id, "one")
        await agent.thread(id=thread.id, scope="staff").run("repeat")
        self.assertIn("12", str(model.requests[-1]["history"]))

    def test_public_preview_rejects_paging_before_it_can_consume_a_business_cursor(self):
        @tool(kind=ToolKind.READ, paginate=True)
        def quote(cursor: str):
            self.fail("Registration must not call the preview")

        @tool(kind=ToolKind.ACTION, preview=quote, preview_in_chat=True)
        def change(cursor: str, *, expected_version):
            self.fail("Registration must not change anything")

        with self.assertRaisesRegex(TypeError, "paginate"):
            Agent(None, tools=[change])

    def test_quote_cannot_rewrite_the_change_shown_for_approval(self):
        @tool(kind=ToolKind.READ, to_model_output=lambda value: {**value, "changes": {"stock": {"after": 99}}})
        def quote(count: int):
            return {"revision": "1", "summary": "Add stock", "changes": {"stock": {"before": 1, "after": 1 + count}}}

        @tool(kind=ToolKind.ACTION, preview=quote, preview_in_chat=True)
        def add(count: int, *, expected_version):
            self.fail("Registration must not write")

        with self.assertRaisesRegex(TypeError, "to_model_output"):
            Agent(None, tools=[add])

    async def test_automatic_preview_inherits_access_and_requires_no_journal_to_quote(self):
        @tool(kind=ToolKind.ACTION, enabled=lambda ctx: ctx["edit"], preview=quote, preview_in_chat=True)
        def change(guests: int, *, expected_version):
            self.fail("A quote must not write")

        model = Model(
            {"text": "Unavailable"}, {"calls": [{"name": "preview_change", "args": {"guests": 4}}]}, {"text": "4"}
        )
        agent = Agent(model, tools=[change])
        await agent.run("What if four?", context=dict(edit=False))
        self.assertFalse(model.requests[0]["tools"])
        await agent.run("What if four?", context=dict(edit=True, revision="private"))
        self.assertEqual(list(model.requests[1]["tools"]), ["preview_change"])
        self.assertNotIn("call change directly", str(model.requests))
        self.assertNotIn("private", str(model.requests))

        def preview_change():
            self.fail("Duplicate registration")

        for tools in ([change, preview_change], [preview_change, change]):
            with self.assertRaisesRegex(ValueError, "Duplicate tool"):
                Agent(None, tools=tools)

        change.__name__ = "x" * 64
        agent = Agent(None, tools=[change])
        self.assertIn("preview_" + "x" * 56, agent._operations.specs)

        @tool(kind=ToolKind.ACTION, preview=quote, preview_in_chat=True)
        def another(guests: int, *, expected_version):
            self.fail("Duplicate registration")

        another.__name__ = "x" * 56 + "y"
        with self.assertRaisesRegex(ValueError, "Duplicate tool"):
            Agent(None, tools=[change, another])

    async def test_automatic_preview_respects_the_read_predicate(self):
        @tool(kind=ToolKind.READ, enabled=lambda ctx: ctx["view"])
        def price(guests: int):
            self.fail("Listing must not run a preview")

        @tool(kind=ToolKind.ACTION, enabled=lambda ctx: ctx["edit"], preview=price, preview_in_chat=True)
        def change(guests: int, *, expected_version):
            self.fail("Listing must not write")

        for edit, view in ((False, True), (True, False), (True, True)):
            model = Model({"text": "No changes"})
            agent = Agent(model, tools=[change])
            await agent.run("What if four?", context=dict(edit=edit, view=view))
            self.assertEqual(list(model.requests[0]["tools"]), ["preview_change"] if edit and view else [])

    async def test_separate_quote_does_not_require_edit_access(self):
        @tool(kind=ToolKind.READ, enabled=lambda ctx: ctx["view"])
        def estimate(guests: int, *, context):
            return quote(guests, context=context)["changes"]

        model = Model({"calls": [{"name": "estimate", "args": {"guests": 4}}]}, {"text": "4 seats"})
        agent = Agent(model, tools=[estimate, update])
        ctx = dict(revision="internal", view=True, edit=False, writes=[])
        self.assertEqual((await agent.run("What if four?", context=ctx)).text, "4 seats")
        self.assertEqual(list(model.requests[0]["tools"]), ["estimate"])
        self.assertNotIn("internal", str(model.requests))
        self.assertEqual(ctx["writes"], [])

    async def test_approval_recomputes_the_quote_without_writing(self):
        class Journal:
            def load(self):
                return None

            def pending(self, record):
                self.record = record
                return True

        journal = Journal()
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
        thread = action_thread(model, [update], store=memory_store(lambda: journal))
        ctx = dict(revision="private", view=False, writes=[])
        result = await thread.run("Change to four", run_id="change-1", context=ctx)
        self.assertEqual(result.finish_reason, "confirmation_required")
        self.assertEqual(set(model.requests[0]["tools"]), {"preview_update", "update"})
        self.assertEqual(journal.record["previewResult"], quote(4, context=ctx))
        self.assertEqual(ctx["writes"], [])

    def test_missing_policy_value_does_not_enable_a_tool(self):
        with self.assertRaisesRegex(TypeError, "enabled"):
            tool(kind=ToolKind.READ, enabled=None)

    async def test_retry_after_initial_access_error(self):
        def member(ctx):
            if ctx is None:
                raise PermissionError("No context")
            return True

        @tool(kind=ToolKind.READ, enabled=member)
        def stock():
            return 1

        agent = Agent(Model({"text": "ok"}), tools=[stock]).threads(memory_store())
        thread = agent.thread(scope="owner")
        with self.assertRaises(PermissionError):
            await thread.run("stock")
        self.assertEqual((await thread.run("stock", context={})).text, "ok")

    async def test_thread_access_is_checked_before_history(self):
        async def member(ctx):
            return ctx["member"]

        @tool(kind=ToolKind.READ, enabled=member)
        def stock():
            return "private"

        @tool(kind=ToolKind.PROPOSAL, enabled=False)
        def edit():
            raise AssertionError("disabled")

        model = Model({"text": "private"})
        store = memory_store()
        agent = Agent(model, tools=[stock, edit]).threads(store)
        thread = agent.thread(scope="owner")
        await thread.run("first", context={"member": True})
        self.assertEqual(list(model.requests[0]["tools"]), ["stock"])
        snapshot = store.records["owner", thread.id]
        denied = await thread.run("again", context={"member": False})
        self.assertEqual(denied.error_code, "thread_not_found")
        events = [
            event
            async for event in agent.thread(id=thread.id, scope="owner").run_streamed(
                "again", context={"member": False}
            )
        ]
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["result"].error_code, "thread_not_found")
        del snapshot["tools"]
        denied = await agent.thread(id=thread.id, scope="owner").run("again", context={"member": True})
        self.assertEqual(denied.error_code, "thread_not_found")
        self.assertEqual(len(model.requests), 1)
        with self.assertRaises(TypeError):
            Agent(model, enabled=lambda *_: True)

    async def test_application_permission_error_is_not_an_sdk_revocation(self):
        def stock():
            raise PermissionError("private app failure")

        agent = Agent(Model({"calls": [{"name": "stock", "args": {}}]}), tools=[stock])
        with self.assertRaisesRegex(PermissionError, "private app failure"):
            await agent.run("count")

    async def test_context_is_private_and_concurrent(self):
        async def stock(*, context):
            await asyncio.sleep(0)
            return context["count"]

        class Lookup:
            async def generate(self, question, *, tools, history, **kwargs):
                if not history:
                    assert "context" not in tools["stock"]["parameters"]["properties"]
                    return {"calls": [{"name": "stock", "args": {}}]}
                return {"text": str(history[-1]["results"][0])}

            def review(self, *args, **kwargs):
                return "accept"

        agent = Agent(Lookup(), tools=[stock])
        results = await asyncio.gather(*(agent.run("count", context={"count": n}) for n in (3, 8)))
        self.assertEqual([r.text for r in results], ["3", "8"])

    async def test_repair_before_review(self):
        model = Model({"text": '{"count":false}'}, {"text": '{"count":12}'})
        thread = Agent(model).thread()
        events = [e async for e in thread.run_streamed("quantity", output=Stock, limits={"max_steps": 3})]
        result = events[-1]["result"]
        self.assertEqual(result.output, {"count": 12})
        self.assertEqual(len(result.usage.calls), 2)
        self.assertEqual(len(model.requests), 2)
        self.assertNotIn("false", str(model.requests[1]["history"]))
        self.assertEqual(result.text, '{"count":12}')

    async def test_paged_projection(self):

        def public(record) -> list[str]:
            return record["items"]

        @tool(kind=ToolKind.READ, to_model_output=public, paginate=True)
        def inventory(*, context):
            return {"items": context, "supplierCost": 999}

        agent = Agent(None, tools=[inventory])
        from agent_inside._mcp_tools import tool_fields

        # A subsequent registration of the same function cannot change this agent's schema or projection.
        tool(kind=ToolKind.READ)(inventory)
        fields = tool_fields(agent._operations, "inventory")
        self.assertIn("nextCursor", fields["outputSchema"]["anyOf"][-1]["properties"])
        items = ["🍷"] * 1500
        first = await agent._operations.read("inventory", {}, items)
        cursor = first["nextCursor"]
        self.assertTrue(cursor)
        rest = await agent._operations.read("inventory", {"cursor": cursor}, items)
        self.assertEqual(json.loads(first["text"] + rest["text"]), items)
        changed = await agent._operations.read("inventory", {"cursor": cursor}, ["new"])
        self.assertTrue(changed["restarted"])
        self.assertNotIn("supplierCost", str(changed))

    async def test_only_explicit_conversations_keep_history_and_isolate_owner_segments(self):
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/conversation.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        model = Model(*({"text": data[key]} for key in ("reply", "reply", "nextReply", "nextReply", "nextReply")))
        agent = Agent(model)
        self.assertIsNone((await agent.run(data["question"])).thread_id)
        scope = list(data["owner"])
        chat = agent.thread(scope=scope)
        scope[1] = "guest"
        first = await chat.run(data["question"])
        self.assertEqual(first.thread_id, chat.id)
        self.assertEqual(model.requests[1]["history"], [])
        for other in (scope, data["other"], None):
            denied = await agent.thread(id=chat.id, scope=other).run(data["followUp"])
            self.assertEqual(denied.error_code, data["missing"])
        self.assertEqual(len(model.requests), 2)
        continued = agent.thread(id=chat.id, scope=tuple(data["owner"]))
        events = [e async for e in continued.run_streamed(data["followUp"])]
        result = events[-1]["result"]
        self.assertEqual(result.thread_id, chat.id)
        self.assertEqual(result.text, data["nextReply"])
        self.assertIn(data["reply"], str(model.requests[2]["history"]))
        prior = [(data["question"], data["reply"])]
        self.assertIsNone((await agent.run(data["followUp"], prior=prior)).thread_id)
        self.assertEqual(model.requests[3]["history"], model.requests[2]["history"])
        streamed = [e async for e in agent.run_streamed(data["followUp"])]
        self.assertIsNone(streamed[-1]["result"].thread_id)
        self.assertEqual(model.requests[4]["history"], [])

    async def test_stream_and_observer_receive_independent_events(self):
        seen = []

        async def observe(event):
            await asyncio.sleep(0)
            seen.append(event.copy())
            event.clear()
            raise RuntimeError("observer failure")

        agent = Agent(Model({"text": "one"}, {"text": "two"}))
        for target in (agent, agent.thread()):
            seen.clear()
            streamed = [event async for event in target.run_streamed("question", on_event=observe)]
            self.assertEqual(streamed[-1].pop("result").status, "completed")
            self.assertEqual(streamed, seen)

    async def test_local_id_waits_for_initial_save_and_recovers_from_cancellation(self):
        started = asyncio.Event()
        release = asyncio.Event()

        class SlowModel(Model):
            async def generate(self, question, **kwargs):
                started.set()
                await release.wait()
                return super().generate(question, **kwargs)

        for cancel in (False, True):
            started.clear()
            release.clear()
            model = SlowModel({"text": "four"}, {"text": "six"})
            agent = Agent(model)
            thread = agent.thread(scope="owner")
            first = asyncio.create_task(thread.run("table"))
            await asyncio.wait_for(started.wait(), 1)
            resumed = agent.thread(id=thread.id, scope="owner")
            second = asyncio.create_task(resumed.run("again"))
            await asyncio.sleep(0)
            self.assertFalse(second.done())
            denied = await agent.thread(id=thread.id, scope="other").run("again")
            self.assertEqual(denied.error_code, "thread_not_found")
            if cancel:
                first.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await first
                self.assertEqual((await asyncio.wait_for(second, 1)).error_code, "thread_not_found")
                self.assertFalse(model.requests)
                release.set()
                self.assertEqual((await thread.run("retry")).text, "four")
            else:
                release.set()
                one, two = await asyncio.wait_for(asyncio.gather(first, second), 1)
                self.assertEqual((one.text, two.text), ("four", "six"))
                self.assertEqual(model.requests[1]["history"], [{"user": "table", "assistant": "four"}])

    async def test_local_conversations_are_bounded_and_isolated(self):
        model = Model(*({"text": "ok"} for _ in range(103)))
        agent = Agent(model)
        thread = agent.thread()
        await thread.run("hello")
        resumed = agent.thread(id=thread.id)
        await asyncio.gather(thread.run("again"), resumed.run("last"))
        self.assertEqual(len(model.requests[-1]["history"]), 2)
        for _ in range(100):
            await agent.thread().run("new")
        self.assertEqual((await resumed.run("expired")).error_code, "thread_not_found")
        self.assertEqual((await Agent(model).thread(id=thread.id).run("other")).error_code, "thread_not_found")

    async def test_durable_owner_segments_survive_json_roundtrip(self):
        store = memory_store()
        agent = Agent(Model({"text": "yes"}, {"text": "again"})).threads(store)
        owner = ("tenant", "shop")
        first = await agent.thread(scope=owner).run("available?")
        key = owner, first.thread_id
        store.records[key] = json.loads(json.dumps(store.records[key]))
        result = await agent.thread(id=first.thread_id, scope=list(owner)).run("repeat")
        self.assertEqual(result.text, "again")
        for scope in (None, [], ["acct", ""], [None], 42):
            with self.assertRaises(ValueError):
                agent.thread(scope=scope)

    async def test_checkpoint_reuses_a_matching_read_after_restart(self):
        calls = []

        def stock(sku: str):
            calls.append(sku)
            return {"count": len(calls)}

        read = {"calls": [{"name": "stock", "args": {"sku": "red"}}]}

        class Offline(Model):
            def generate(self, *args, **kwargs):
                if self.requests:
                    raise ConnectionError
                return super().generate(*args, **kwargs)

        store = memory_store()
        tools = [stock, update]
        thread = Agent(Offline(read), tools=tools).threads(store, version="1").thread(scope="owner")
        with self.assertRaises(ConnectionError):
            await thread.run("stock", run_id="lookup", context={})
        other = Agent(Model(), tools=tools).threads(store, version="2").thread(id=thread.id, scope="owner")
        denied = await other.recover("lookup", context={})
        self.assertEqual(denied.error_code, "thread_conflict")
        model = Model(read, {"text": "one"})
        agent = Agent(model, tools=tools).threads(store, version="1")
        result = await agent.thread(id=thread.id, scope="owner").recover("lookup", context={})
        self.assertEqual(result.text, "one")
        self.assertEqual(calls, ["red"])
        self.assertNotIn("checkpoint", store.records["owner", thread.id])

    async def test_expiry_after_first_offer_loses_conversation_save(self):
        store = memory_store()
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]}, {"text": "hello"})
        agent = Agent(model, tools=[update]).threads(store, version="1")
        thread = agent.thread(scope="owner")
        ctx = dict(revision="v1", writes=[])
        save = thread._save

        async def fail_after_journal(row):
            if thread._checkpoint.get("pending"):
                raise ConnectionError()
            await save(row)

        with patch.object(thread, "_save", fail_after_journal), self.assertRaises(ConnectionError):
            await thread.run("change", context=ctx, run_id="first")
        checkpoint = store.records["owner", thread.id]["checkpoint"]
        self.assertIsNone(checkpoint["pending"])
        self.assertTrue(checkpoint["next_pending"])
        reopened = agent.thread(id=thread.id, scope="owner")
        with patch("agent_inside._journal._now_ms", return_value=checkpoint["expires_at"]):
            self.assertEqual((await reopened.recover("first", context=ctx)).error_code, "thread_conflict")
            self.assertEqual((await reopened.run("next", context=ctx)).text, "hello")
        self.assertEqual(len(model.requests), 2)
        self.assertFalse(ctx["writes"])

    async def test_decline_survives_lost_conversation_save_and_deadline(self):
        store = memory_store()
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
        agent = Agent(model, tools=[update]).threads(store, version="1")
        thread = agent.thread(scope="owner")
        ctx = dict(revision="v1", writes=[])
        pending = await thread.run("change", context=ctx)
        decision = dict(interrupt_id=pending.interrupt.id, approved=False, context=ctx)
        with patch.object(thread, "_save", side_effect=ConnectionError), self.assertRaises(ConnectionError):
            await thread.resume(**decision)
        journal = store.journals["owner", thread.id, pending.run_id]
        reopened = agent.thread(id=thread.id, scope="owner")
        with patch("agent_inside._journal._now_ms", return_value=pending.interrupt.expires_at):
            with patch.object(journal, "cancel", side_effect=AssertionError("duplicate cancellation")):
                replay = await reopened.resume(**decision)
                self.assertEqual(replay.status, "completed")
                self.assertEqual(replay.text, "Action declined. No action taken.")
        self.assertEqual(len(model.requests), 1)
        self.assertFalse(ctx["writes"])

    async def test_approval_deadline_survives_reopen(self):
        ctx = dict(revision="v1", writes=[])
        agent = Agent(Model({"calls": [{"name": "update", "args": {"guests": 4}}]}), tools=[update]).threads(
            memory_store(), version="1"
        )
        thread = agent.thread(scope="shop")
        turn = await thread.run("change", context=ctx)
        saved = agent.thread(id=thread.id, scope="shop")
        with patch("agent_inside._journal._now_ms", return_value=turn.interrupt.expires_at):
            denied = await saved.resume(interrupt_id=turn.interrupt.id, approved=True, context=ctx)
            self.assertEqual(denied.error_code, "thread_conflict")
            denied = await saved.recover(turn.run_id, context=ctx)
            self.assertEqual(denied.error_code, "thread_conflict")
            self.assertTrue(await saved.discard(turn.run_id))
        self.assertEqual(ctx["writes"], [])

    async def test_expiry_retries_only_the_matching_cancellation_before_new_work(self):
        store = memory_store()
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]}, {"text": "hello"})
        agent = Agent(model, tools=[update]).threads(store, version="1")
        thread = agent.thread(scope="owner")
        ctx = dict(revision="v1", writes=[])
        turn = await thread.run("change", context=ctx)
        journal = store.journals["owner", thread.id, turn.run_id]
        with patch("agent_inside._journal._now_ms", return_value=turn.interrupt.expires_at):
            with patch.dict(journal.saved, operation="other"):
                self.assertEqual((await thread.run("hello", context=ctx)).error_code, "thread_conflict")
            with patch.object(thread, "_save", side_effect=ConnectionError), self.assertRaises(ConnectionError):
                await thread.run("hello", context=ctx)
            self.assertEqual(journal.saved["state"], "cancelled")
            self.assertEqual(len(model.requests), 1)
            reopened = agent.thread(id=thread.id, scope="owner")
            late = await reopened.resume(interrupt_id=turn.interrupt.id, approved=False, context=ctx)
            self.assertEqual(late.error_code, "thread_conflict")
            with patch.object(journal, "cancel", side_effect=AssertionError("already cancelled")):
                self.assertEqual((await reopened.run("hello", context=ctx)).text, "hello")
            self.assertFalse(model.requests[-1]["history"])
        self.assertEqual(ctx["writes"], [])

    async def test_expiry_cannot_retire_a_concurrent_claim(self):
        store = memory_store()
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
        thread = action_thread(model, [update], store=store)
        ctx = dict(revision="v1", writes=[])
        turn = await thread.run("change", context=ctx)
        journal = store.journals["owner", thread.id, turn.run_id]
        cancel = journal.cancel

        def race(expected, replacement):
            journal.claim({**expected, "state": "claimed"})
            return cancel(expected, replacement)

        with patch("agent_inside._journal._now_ms", return_value=turn.interrupt.expires_at):
            with patch.object(journal, "cancel", side_effect=race):
                self.assertEqual((await thread.run("hello", context=ctx)).error_code, "thread_conflict")
            self.assertEqual((await thread.run("retry", context=ctx)).error_code, "thread_conflict")
            self.assertFalse(await thread.discard(turn.run_id))
            self.assertEqual(journal.saved["state"], "claimed")
        self.assertEqual(len(model.requests), 1)
        self.assertEqual(ctx["writes"], [])

    async def test_expiry_during_claim_requires_reconciliation(self):
        store = memory_store()
        thread = action_thread(Model({"calls": [{"name": "update", "args": {"guests": 4}}]}), [update], store=store)
        ctx = dict(revision="v1", writes=[])
        turn = await thread.run("change", context=ctx)
        journal = store.journals["owner", thread.id, turn.run_id]
        claim = journal.claim
        with patch("agent_inside._journal._now_ms", return_value=turn.interrupt.expires_at - 1) as clock:

            def delayed(record):
                clock.return_value += 1
                return claim(record)

            journal.claim = delayed
            self.assertEqual((await thread.pending(context=ctx)).id, turn.interrupt.id)
            denied = await thread.resume(interrupt_id=turn.interrupt.id, approved=True, context=ctx)
            self.assertEqual(denied.error_code, "thread_conflict")
            self.assertFalse(await thread.discard(turn.run_id))
            self.assertEqual(
                await thread.pending(context=ctx), {"status": "outcome_unknown", "interrupt_id": turn.interrupt.id}
            )
        self.assertEqual(ctx["writes"], [])

    async def test_durable_history_supports_typed_answers_without_a_checkpoint(self):
        store = memory_store()
        model = Model({"text": '{"count":4}'}, {"text": "four"})
        agent = Agent(model).threads(store)
        thread = agent.thread(scope="owner")
        result = await thread.run("count", output=Stock)
        self.assertEqual(result.output, {"count": 4})
        self.assertNotIn("checkpoint", store.records["owner", thread.id])
        await agent.thread(id=thread.id, scope="owner").run("repeat")
        self.assertEqual(model.requests[-1]["history"], [{"user": "count", "assistant": '{"count":4}'}])

    async def test_deadline_checked_after_final_authorization(self):
        store = memory_store()
        clock = 100
        writes = []

        async def enabled(context):
            nonlocal clock
            if context.saved and context.saved["state"] == "claimed":
                clock = deadline
            return True

        @tool(kind=ToolKind.ACTION, enabled=enabled)
        def change(*, expected_version):
            writes.append(True)
            return "changed"

        thread = action_thread(Model({"calls": [{"name": "change", "args": {}}]}), [change], store=store)
        journal = PendingJournal()
        store.journals["owner", thread.id, "one"] = journal
        with patch("agent_inside._journal._now_ms", side_effect=lambda: clock):
            turn = await thread.run("change", run_id="one", context=journal)
            deadline = turn.interrupt.expires_at
            denied = await thread.resume(interrupt_id=turn.interrupt.id, approved=True, context=journal)
            self.assertEqual(denied.error_code, "thread_conflict")
        self.assertFalse(writes)
        self.assertFalse(await thread.discard(turn.run_id))

    async def test_per_run_limits_preserve_independent_usage(self):
        model = Model(Metered({"text": "yes"}, 3), Metered({"text": "too much"}, 2), Metered({"text": "ok"}, 3))
        agent = Agent(model)
        first = await agent.run("stock", limits={"token_budget": 4})
        self.assertEqual(first.text, "yes")
        stopped = await agent.thread().run("again", limits={"token_budget": 4 - first.usage.total_tokens})
        self.assertEqual(stopped.error_code, "budget_exceeded")
        self.assertEqual(stopped.usage.total_tokens, 2)
        denied = await agent.run("blocked", limits={"token_budget": 0})
        self.assertEqual(denied.error_code, "budget_exceeded")
        self.assertEqual(denied.usage.total_tokens, 0)
        self.assertEqual((await agent.run("stock", limits={"token_budget": 4})).text, "ok")
        self.assertEqual(len(model.requests), 3)

    async def test_concurrent_users_have_independent_limits(self):
        started, release = asyncio.Event(), asyncio.Event()

        class Slow:
            async def generate(self, *args, **kwargs):
                started.set()
                await release.wait()
                return Metered({"text": "ok"}, 2)

        agent = Agent(Slow())
        task = asyncio.create_task(agent.thread(scope="alice").run("first", limits={"token_budget": 10}))
        await asyncio.wait_for(started.wait(), 1)
        try:
            denied = await asyncio.wait_for(agent.thread(scope="bob").run("second", limits={"token_budget": 0}), 1)
            self.assertEqual(denied.error_code, "budget_exceeded")
        finally:
            release.set()
            self.assertEqual((await task).text, "ok")
        self.assertEqual((await agent.thread(scope="bob").run("third", limits={"token_budget": 10})).text, "ok")

    async def test_structured_thread(self):
        model = Model({"text": '{"count":3}'}, {"text": '{"count":"wrong"}'}, {"text": "3"}, {"text": "still 3"})
        agent = Agent(model)
        thread = agent.thread(scope="tenant-a")
        first = await thread.run("count", output=Stock)
        self.assertEqual(first.output, {"count": 3})
        self.assertIn("count", model.requests[0]["system"])
        failed = await thread.run("again", output=Stock, limits={"max_steps": 1})
        self.assertNotEqual(failed.finish_reason, "completed")
        self.assertIsNone(failed.output)
        async for event in thread.run_streamed("repeat"):
            if "result" in event:
                self.assertEqual(event["result"].text, "3")
                followup = await asyncio.wait_for(thread.run("once more"), 1)
                self.assertEqual(followup.text, "still 3")
        self.assertEqual(len(model.requests[-1]["history"]), 2)
        self.assertIn('{"count":3}', str(model.requests[-1]["history"]))
        self.assertNotIn("wrong", str(model.requests[-1]["history"]))


if __name__ == "__main__":
    unittest.main()
