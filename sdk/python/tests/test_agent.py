import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from enum import IntEnum
from pathlib import Path
from typing import Literal, NotRequired, TypedDict

from agent_inside import Agent, Metered, ProviderFailure, ToolKind, tool
from agent_inside._contracts import Result, Usage
from thread_store import PendingJournal, action_thread, memory_store


def classifier(decide):
    class Model:
        def classify(self, question):
            return decide()

    return Model()


class Script:
    def __init__(self, *steps, verdict="accept"):
        self.steps = iter(steps)
        self.verdict = verdict
        self.reviews = []

    async def generate(self, question, **context):
        return next(self.steps)

    async def review(self, question, proposal, **context):
        self.reviews.append(proposal)
        return self.verdict


def call(name, **args):
    return {"name": name, "args": args}


class Steering(list):
    def peek(self):
        return self[0] if self else None

    def ack(self, text):
        assert self.pop(0) == text


class TurnReplayTests(unittest.TestCase):
    def test_public_status_groups_runtime_reasons(self):
        usage = Usage(0, 0, 0, 0)
        for reason in ("completed", "max_steps", "budget_exceeded", "cancelled"):
            self.assertEqual(Result._from_runtime(None, reason, usage).finish_reason, reason)
        for reason in ("confirmation_required", "proposal"):
            self.assertEqual(Result._from_runtime(None, reason, usage).finish_reason, "interrupted")
        self.assertEqual(Result._from_runtime(None, "unavailable", usage).finish_reason, "error")

    def test_versioned_approval(self):
        from agent_inside._turn import Turn

        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/approval.v1.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        proposal = call(data["tool"], **data["input"])
        catalog = json.dumps(
            [
                {
                    "name": data["tool"],
                    "kind": "action",
                    "contractVersion": "1",
                    "parameters": data["parameters"],
                }
            ]
        )

        def step(turn, value, **receipt):
            return json.loads(turn.step(json.dumps({"value": value, **receipt})))

        def begin(saved):
            turn = Turn.configured('{"maxSteps":2}', catalog)
            request = step(turn, None, operation="op", journal={"question": "book", "saved": saved})
            return turn, request

        turn, _ = begin(None)
        self.assertEqual(step(turn, {"calls": [proposal]})["review"], proposal)
        self.assertEqual(step(turn, "accept")["preview"], proposal)
        pending = step(turn, data["initialPreview"])["pending"]
        self.assertEqual(step(turn, False)["pending"], pending)
        for state in ("pending", "claimed"):
            old = dict(pending, state=state)
            old.pop("previewResult")
            self.assertEqual(begin(old)[1]["stop"], "thread_conflict")
        revision = data["initialPreview"]["revision"]
        for case in data["cases"]:
            with self.subTest(case=case["id"]):
                turn, request = begin(pending)
                self.assertEqual(request["preview"], proposal)
                result = step(turn, case["resumedPreview"])
                executions, writes = [], []
                if "approve" in result:
                    facts = {"authorized": True, "valid": True, "revision": revision}
                    claim = step(turn, {"approved": pending, **facts})["claim"]
                    dispatch = step(turn, {"claimed": claim, **facts})
                    self.assertEqual(dispatch["execute"], [proposal])
                    self.assertEqual(dispatch["expectedVersion"], revision)
                    executions.extend(dispatch["execute"])
                    if dispatch["expectedVersion"] == case.get("versionAtWrite", revision):
                        writes.extend(executions)
                        result = step(turn, ["updated"])
                    else:
                        result = step(turn, {"status": "version_conflict"})
                    self.assertEqual(begin(claim)[1]["reconcile"], proposal)
                else:
                    self.assertNotIn("execute", result)
                    self.assertNotIn("claim", result)
                    self.assertEqual(result["pending"]["previewResult"], case["resumedPreview"])
                self.assertEqual(
                    case["expected"],
                    {
                        "executionCount": len(executions),
                        "writeCount": len(writes),
                        "requiresNewApproval": result.get("stop") in ("confirmation_required", "version_conflict"),
                    },
                )


class AgentTests(unittest.IsolatedAsyncioTestCase):
    async def test_misplaced_thread_id_never_starts_a_new_conversation(self):
        from unittest.mock import AsyncMock

        store = memory_store()
        model = Script()
        model.generate = AsyncMock(return_value={"text": "unexpected"})
        agent = Agent(model, storage=store, version="1")
        with self.assertRaises(TypeError):
            await agent.run("continue", thread_id="existing")
        with self.assertRaises(TypeError):
            async for _ in agent.run_streamed("continue", thread_id="existing"):
                self.fail("Unexpected progress")
        model.generate.assert_not_called()
        self.assertEqual(store.records, {})

    def test_invalid_thread_ids_are_rejected(self):
        for key in ("", "  ", 42):
            with self.assertRaises(ValueError):
                Agent(None).thread(id=key)

    async def test_independent_reviewer_for_runs_and_threads(self):
        def stock() -> int:
            return 1

        read = {"calls": [call("stock")]}
        model = Script(read, {"text": "one"}, read, {"text": "two"})
        classified = []
        model.classify = classified.append
        reviewer = Script()
        agent = Agent(model, tools=[stock], reviewer=reviewer)
        self.assertEqual((await agent.run("First?")).text, "one")
        self.assertEqual((await agent.thread().run("Next?")).text, "two")
        self.assertEqual(classified, ["First?", "Next?"])
        self.assertEqual(model.reviews, [])
        self.assertEqual(len(reviewer.reviews), 2)
        with self.assertRaises(TypeError):
            Agent(model, reviewer=object())

    async def test_typed_price_maps_preserve_finite_decimals(self):
        class Stock(TypedDict):
            prices: dict[str, float]

        for price in (12.5, 12, 2**70 + 1, True, "private", float("nan"), float("inf")):

            def stock() -> list[Stock]:
                return [{"prices": {"red": price}}]

            provider = Script({"calls": [call("stock")]}, {"text": "OK"})
            task = Agent(provider, tools=[stock]).run("Prices?")
            if type(price) in (float, int) and price in (12.5, 12):
                self.assertEqual((await task).text, "OK")
            else:
                with self.assertRaisesRegex(ValueError, "^Invalid read result$"):
                    await task

    def test_unsupported_return_annotation_points_to_public_fields(self):
        class Stock(TypedDict):
            detail: dict

        def inventory() -> list[Stock]:
            return []

        with self.assertRaisesRegex(TypeError, r"inventory.*detail.*TypedDict"):
            Agent(None, tools=[inventory])

    async def test_invalid_read_output_stays_out_of_history(self):
        def price() -> int:
            return "private"

        model = Script({"calls": [call("price")]}, {"text": "private"})
        with self.assertRaisesRegex(ValueError, "^Invalid read result$"):
            await Agent(model, tools=[price]).run("Price?")
        self.assertEqual(model.reviews, [call("price")])

    async def test_review_observes_the_recovery_offer(self):
        class Provider(Script):
            def review(self, question, proposal, *, tools, **kwargs):
                if "name" in proposal:
                    return "lookup"
                self.final_tools = tools
                return "accept"

        def stock() -> int:
            self.fail("rejected read executed")

        request = {"calls": [call("stock")]}
        provider = Provider(request, request, {"text": "Cannot confirm."})
        result = await Agent(provider, tools=[stock]).run("Store stock?")
        self.assertEqual(result.text, "Cannot confirm.")
        self.assertFalse(hasattr(provider, "final_tools"))

    async def test_model_is_required_only_for_inference_when_explicitly_none(self):
        with self.assertRaisesRegex(TypeError, "model"):
            await Agent(None).run("ready")

    async def test_small_exponents_use_python_wire_bytes(self):
        def stock():
            return [1e-8] * 2800

        class Provider(Script):
            def review(self, question, proposal, *, history, **kwargs):
                if "text" in proposal:
                    assert history[1]["results"][0]["originalBytes"] == 16801
                return "accept"

        provider = Provider({"calls": [call("stock")]}, {"text": "incomplete"})
        await Agent(provider, tools=[stock]).run("stock")

    async def test_correction_at_limits_remains_in_queue(self):
        for steps, tokens, reason in [(1, 10, "max_steps"), (2, 2, "budget_exceeded")]:
            queue = Steering()

            class Provider(Script):
                def review(self, *args, **kwargs):
                    queue.append("cancel")
                    return Metered("accept", 1)

            @tool(kind=ToolKind.ACTION)
            def reserve(*, expected_version):
                self.fail("stale write")

            provider = Provider(Metered({"calls": [call("reserve")]}, 1))
            agent = action_thread(provider, [reserve])
            result = await agent.run("reserve", limits={"max_steps": steps, "token_budget": tokens}, steering=queue)
            self.assertEqual(result.finish_reason, reason)
            self.assertEqual(queue, ["cancel"])

    async def test_signature_defaults_do_not_leak_across_shared_argument_dicts(self):
        seen = []

        def stock(venue: str | None = None):
            seen.append(venue)
            return 3

        def openings(venue: str | None):
            seen.append(venue)
            return 2

        args = {}
        calls = [{"name": name, "args": args} for name in ("stock", "openings")]
        provider = Script({"calls": calls}, {"text": "Which venue?"})
        result = await Agent(provider, tools=[stock, openings]).run("Compare")
        self.assertEqual(result.text, "Which venue?")
        self.assertEqual(provider.reviews, [])
        self.assertEqual(seen, [])
        self.assertEqual(args, {})

    async def test_default_none_is_one_dispatch_identity(self):
        seen = []

        def count(venue: str | None = None):
            seen.append(venue)
            return 3

        empty, explicit = call("count"), call("count", venue=None)
        provider = Script({"calls": [empty]}, {"calls": [explicit]}, {"text": "3"})
        result = await Agent(provider, tools=[count]).run("Total?")
        self.assertEqual(result.text, "3")
        self.assertEqual(seen, [None])
        self.assertEqual(provider.reviews, [explicit])
        self.assertEqual(empty["args"], {})

    async def test_correct_a_nested_filter_batch_before_review(self):
        class Filter(TypedDict):
            state: Literal["active", "pending"]
            day: int | None
            note: NotRequired[str]

        seen = []

        def count(filters: list[Filter], *, venue: str | None = None):
            seen.append((filters, venue))
            return 1

        active = call("count", filters=[{"state": "active", "day": None}])
        pending = call("count", filters=[{"state": "pending", "day": 0, "note": "lunch"}], venue="east")
        invalid = [
            {"state": "other", "day": 0},
            {"state": "pending"},
            {"state": "pending", "day": True},
            {"state": "active", "day": 1, "extra": 3},
            {"state": "pending", "day": None, "note": None},
        ]
        provider = Script(
            *({"calls": [active, call("count", filters=[row])]} for row in invalid),
            {"calls": [active, pending]},
            {"text": "2"},
        )
        result = await Agent(provider, tools=[count]).run(
            "Total?", limits={"max_steps": len(invalid) + 2, "max_parallel_reads": 2}
        )
        self.assertEqual(result.text, "2")
        self.assertEqual(seen, [(active["args"]["filters"], None), (pending["args"]["filters"], "east")])
        normalized = call("count", filters=active["args"]["filters"], venue=None)
        self.assertEqual(provider.reviews, [normalized, pending])

    async def test_a_nested_write_needs_the_exact_reviewed_arguments(self):
        class Line(TypedDict):
            sku: Literal["red", "blue"]
            qty: int

        written = []

        @tool(kind=ToolKind.ACTION)
        def reserve(lines: list[Line], *, expected_version):
            written.append(lines)
            return "Reserved."

        valid = call("reserve", lines=[{"sku": "red", "qty": 1}])
        invalid = call("reserve", lines=[{"sku": "red", "qty": 2**53}])
        provider = Script({"calls": [invalid]}, {"calls": [valid]})
        store = memory_store()
        thread = action_thread(provider, [reserve], store=store)
        pending = await thread.run("Reserve")
        self.assertEqual(store.journals[thread.id, pending.run_id].saved["call"], valid)
        self.assertFalse(written)
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.text, "Reserved.")
        self.assertEqual(provider.reviews, [valid])
        self.assertEqual(written, [valid["args"]["lines"]])

        # Native tuples and nested enum subclasses must not become valid
        # lists and integers merely by crossing the JSON boundary.
        class Qty(IntEnum):
            ONE = 1

        for lines in [tuple(valid["args"]["lines"]), [{"sku": "red", "qty": Qty.ONE}]]:
            provider = Script({"calls": [call("reserve", lines=lines)]})
            with self.assertRaises(ValueError):
                await action_thread(provider, [reserve]).run("Reserve")
            self.assertEqual(provider.reviews, [])

        self.assertEqual(len(written), 1)

    async def test_steering_prevents_stale_approval_and_reselects_history(self):
        pending, writes = Steering(), []

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            writes.append(True)
            return "saved"

        class Provider:
            def generate(self, question, *, history, **kwargs):
                if question == "a":
                    return {"text": "b"}
                if question == "reserve":
                    assert len(history) == 1
                    return {"calls": [call("reserve")]}
                assert question.endswith("cancel")
                assert not history
                return {"text": "cancelled"}

            def review(self, question, proposal, **kwargs):
                if "name" in proposal:
                    pending.append("x" * 16384 + "cancel")
                return "accept"

        agent = action_thread(Provider(), [reserve])
        await agent.run("a")
        result = await agent.run("reserve", steering=pending)
        self.assertEqual(result.text, "cancelled")
        self.assertEqual(pending, [])
        self.assertEqual(writes, [])

    async def test_thread_keeps_acknowledged_corrections(self):
        for streamed in (False, True):

            class FollowUp(Script):
                async def generate(self, question, **context):
                    if question == "repeat":
                        return {"text": context["history"][-1]["user"]}
                    return await super().generate(question, **context)

            model = FollowUp({"text": "four"}, {"text": "updated"})
            agent = Agent(model)
            thread = agent.thread()
            pending = Steering(["actually three"])
            if streamed:
                async for _ in thread.run_streamed("four", steering=pending):
                    pass
            else:
                await thread.run("four", steering=pending)
            self.assertEqual(pending, [])
            self.assertEqual((await thread.run("repeat")).text, "four\nactually three")

    async def test_write_seals_steering_before_approval(self):
        pending = Steering()

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            pending.append("new input")
            return "saved"

        agent = action_thread(Script({"calls": [call("reserve")]}), [reserve])
        turn = await agent.run("reserve", steering=pending)
        result = await agent.resume(interrupt_id=turn.interrupt.id, approved=True)
        self.assertEqual(result.text, "saved")
        self.assertEqual(pending, ["new input"])

    async def test_stale_and_oversized_results_never_reach_review(self):
        def page(sku: str, cursor: str):
            if sku == "huge":
                return "赤" * 6000
            return {"text": "fresh" if cursor else "stale", "restarted": bool(cursor), "nextCursor": None}

        class Provider(Script):
            def review(self, question, proposal, *, history, **kwargs):
                if "text" in proposal:
                    assert "stale" not in str(history)
                    assert history[0]["proposal"]["calls"] == [call("page", sku="huge", cursor="")]
                    assert history[1]["results"][0]["originalBytes"] == 18002
                    assert history[3]["results"][0]["text"] == "fresh"
                return "accept"

        script = Provider(
            {"calls": [call("page", sku="red", cursor=""), call("page", sku="huge", cursor="")]},
            {"calls": [call("page", sku="red", cursor="a")]},
            {"text": "fresh"},
        )
        result = await Agent(script, tools=[page]).run("red", limits={"max_parallel_reads": 2})
        self.assertEqual(result.text, "fresh")

    async def test_versioned_reservation_journal(self):
        import sqlite3

        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/approval.v1.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        proposal = call(data["tool"], **data["input"])
        initial = data["initialPreview"]
        facts = {"authorized": True, "valid": True, "revision": initial["revision"]}
        db = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(db.close)
        db.execute("CREATE TABLE reservations(id TEXT PRIMARY KEY, guests INTEGER, revision TEXT, receipt TEXT UNIQUE)")

        class Journal:
            saved = None
            preview_result = initial

            def load(self):
                return self.saved

            def pending(self, record):
                self.saved = record
                return True

            def preview(self, name, args):
                return self.preview_result

            def claim(self, record):
                if mode == "revoked" or self.saved != {**record, "state": "pending"}:
                    return False
                self.saved = record
                if mode == "cancel":
                    asyncio.current_task().cancel()
                return {"claimed": record, **facts}

            def reconcile(self, action):
                row = db.execute(
                    "SELECT guests FROM reservations WHERE receipt=?", (self.saved["operation"],)
                ).fetchone()
                return {"status": "completed", "text": str(row[0])} if row else {"status": "unknown"}

        @tool(kind=ToolKind.ACTION)
        def updateReservation(reservationId: str, guests: int, *, expected_version: str):
            executions.append((reservationId, guests, expected_version))
            changed = db.execute(
                "UPDATE reservations SET guests=?, revision='v3', receipt=? "
                "WHERE id=? AND revision=? AND receipt IS NULL",
                (guests, operation, reservationId, expected_version),
            )
            if not changed.rowcount:
                return {"status": "version_conflict"}
            if mode == "lost":
                raise ConnectionError("lost after commit")
            return "Updated"

        class ReservationModel(Script):
            def generate(self, question, *, tools, **kwargs):
                params = tools[data["tool"]]["parameters"]
                assert set(params["properties"]) == set(data["input"])
                return Metered({"calls": [proposal]}, 1, {"cost": 0.01})

        for case in [*data["cases"], *({"id": mode} for mode in ("revoked", "cancel", "tamper", "lost"))]:
            mode = case["id"]
            with self.subTest(case=mode):
                operation = "booking-" + mode
                journal = Journal()
                store = memory_store(lambda: journal)
                executions = []
                db.execute("INSERT OR REPLACE INTO reservations VALUES ('123', 2, ?, NULL)", (initial["revision"],))
                first = action_thread(
                    ReservationModel(verdict=Metered("accept", 1, {"cost": 0.01})), [updateReservation], store=store
                )
                pending = await first.run("book", run_id=operation, limits={"token_budget": 10})
                self.assertEqual(pending.finish_reason, "interrupted")
                self.assertEqual(pending.interrupt.preview, {k: v for k, v in initial.items() if k != "revision"})
                self.assertEqual(journal.saved["previewResult"], initial)
                journal.preview_result = case.get("resumedPreview", initial)
                if "versionAtWrite" in case:
                    db.execute("UPDATE reservations SET revision=?", (case["versionAtWrite"],))
                resumed = Agent(None, tools=[updateReservation], storage=store, version="1").thread(id=first.id)

                async def confirm():
                    return await resumed.resume(
                        interrupt_id=pending.interrupt.id, approved=True, limits={"token_budget": 5}
                    )

                if mode == "cancel":
                    with self.assertRaises(asyncio.CancelledError):
                        await asyncio.create_task(confirm())
                    self.assertEqual((await confirm()).error_code, "thread_conflict")
                elif mode == "lost":
                    self.assertEqual(await resumed.pending(), pending.interrupt)
                    self.assertEqual(executions, [])
                    with self.assertRaises(ConnectionError):
                        await confirm()
                    self.assertEqual(
                        (
                            await resumed.resume(
                                interrupt_id=pending.interrupt.id, approved=True, limits={"token_budget": 0}
                            )
                        ).text,
                        "4",
                    )
                elif mode == "tamper":
                    journal.saved["call"]["args"]["guests"] += 1
                    denied = await confirm()
                    self.assertEqual(denied.error_code, "thread_conflict")
                else:
                    result = await confirm()
                    if mode == "revoked":
                        self.assertEqual(result.error_code, "thread_conflict")
                    else:
                        renew = case.get("expected", {}).get("requiresNewApproval", True)
                        if "versionAtWrite" in case:
                            self.assertEqual(result.finish_reason, "error")
                            self.assertEqual(result.error_code, "version_conflict")
                            self.assertIsNone(result.interrupt)
                            self.assertNotIn("checkpoint", store.records[first.id])
                        else:
                            self.assertEqual(result.finish_reason, "interrupted" if renew else "completed")
                        if renew:
                            self.assertEqual((await confirm()).error_code, "invalid_request")
                expected = case.get("expected", {})
                self.assertEqual(executions, [("123", 4, "v1")] * expected.get("executionCount", int(mode == "lost")))
                guests, receipt = db.execute("SELECT guests, receipt FROM reservations").fetchone()
                self.assertEqual(
                    (guests, receipt),
                    (4, operation) if expected.get("writeCount", mode == "lost") else (2, None),
                )

    async def test_resume_authorizes_exact_saved_action_and_losing_claim_stops(self):
        writes = []

        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            writes.append(sku)
            return "Reserved"

        class Journal(PendingJournal):
            claims = 0
            authorized = False

            def claim(self, record):
                self.claims += 1
                return super().claim(record) if self.authorized else False

        journal = Journal()
        proposal = {"calls": [call("reserve", sku="red")]}

        class NoCap(Script):
            async def generate(self, question, *, tools, history, tier, system):
                return next(self.steps)

        thread = action_thread(NoCap(proposal), [reserve], store=memory_store(lambda: journal))
        pending = await thread.run("Reserve", run_id="order-1")
        self.assertEqual(pending.finish_reason, "interrupted")
        self.assertEqual(await thread.pending(), pending.interrupt)
        self.assertEqual((journal.claims, writes), (0, []))
        denied = await thread.resume(interrupt_id="other", approved=True)
        self.assertEqual(denied.error_code, "invalid_request")
        decision = dict(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual((await thread.resume(**decision)).error_code, "thread_conflict")
        self.assertEqual(writes, [])
        journal.authorized = True
        confirmed = await thread.resume(**decision, limits={"token_budget": 0, "max_output_tokens": 128})
        self.assertEqual((confirmed.text, confirmed.usage.total_tokens), ("Reserved", 0))
        self.assertEqual((await thread.resume(**decision)).text, "Action completed.")
        self.assertEqual(journal.claims, 2)
        self.assertEqual(writes, ["red"])

    async def test_unmetered_classification_cannot_bypass_a_limit(self):
        for value in (None, {"classification": None}):
            result = await Agent(classifier(lambda: value)).run("ready", limits={"token_budget": 1})
            self.assertEqual(result.error_code, "budget_exceeded")
            self.assertIsNone(result.usage.total_tokens)

    async def test_default_generation_budget(self):
        provider = Script(*[{"calls": [call("stock", sku=42)]} for _ in range(5)], {"text": "unexpected"})

        def stock(sku: str):
            self.fail("invalid call executed")

        result = await Agent(provider, tools=[stock]).run("ready")
        self.assertEqual(next(provider.steps), {"text": "unexpected"})
        self.assertEqual(result.finish_reason, "max_steps")

    async def test_zero_generations_preserves_the_python_stop_reason(self):
        result = await Agent(classifier(self.fail)).run("ready", limits={"max_steps": 0})
        self.assertEqual(result.finish_reason, "max_steps")

    async def test_invalid_limits_stop_before_access_checks_and_classification(self):
        @tool(enabled=lambda context: invoked.append("access") or True)
        def stock() -> int:
            """Check stock."""
            return 1

        def classify():
            invoked.append(True)
            return Metered({"classification": None}, 1, {"cost": 0.01})

        for limits in (
            {"max_parallel_reads": 0},
            {"max_parallel_reads": 2**53},
            {"max_tool_output_bytes": 0},
            {"max_output_tokens": 0},
            {"max_parallel_reads": False},
            {"max_tokens": 2**53},
            {"max_steps": True},
            {"max_steps": 2**32},
        ):
            with self.subTest(limits=limits):
                invoked = []
                with self.assertRaises(ValueError):
                    await Agent(classifier(classify), tools=[stock]).run("ready", limits=limits)
                self.assertEqual(invoked, [])

    async def test_failed_first_exchange_is_not_history(self):
        from unittest.mock import AsyncMock

        class Model:
            def generate(self, question, *, history, **kwargs):
                histories.append(history.copy())
                return {"text": question}

        for failure in ("save", "commit"):
            with self.subTest(failure=failure):
                histories = []
                store = memory_store()

                @asynccontextmanager
                async def transaction(key):
                    async with store(key) as row:
                        if not histories and failure == "save":
                            row.save = AsyncMock(side_effect=OSError("save"))
                        yield row
                        if len(histories) == 1 and failure == "commit":
                            del store.records[key]
                            raise OSError("commit")

                thread = Agent(Model(), storage=transaction).thread()
                with self.assertRaisesRegex(OSError, failure):
                    await thread.run("unsaved")
                self.assertEqual((await thread.run("retry")).text, "retry")
                self.assertEqual(histories, [[], []])
                self.assertEqual(store.records[thread.id]["prior"], [("retry", "retry")])
                del store.records[thread.id]
                self.assertEqual((await thread.run("deleted")).error_code, "thread_not_found")

    async def test_invalid_limits_do_not_block_a_new_turn(self):
        store = memory_store()
        thread = Agent(Script({"text": "ready"}), storage=store).thread()
        with self.assertRaises(ValueError):
            await thread.run("invalid", limits={"max_parallel_reads": 0})
        self.assertFalse(store.records)
        self.assertEqual((await thread.run("valid")).text, "ready")

    async def test_zero_tokens_prevent_classification(self):
        result = await Agent(classifier(self.fail)).run("ready", limits={"token_budget": 0})
        self.assertEqual(result.finish_reason, "budget_exceeded")
        self.assertEqual(result.usage.total_tokens, 0)

    async def test_classifier_failure_preserves_reported_usage(self):

        def classify():
            return Metered(ProviderFailure("transient"), 7, {"cost": 0.03})

        provider = classifier(classify)
        result = await Agent(provider).run("ready", limits={"token_budget": 100})
        self.assertEqual(result.finish_reason, "error")
        self.assertEqual(result.usage.total_tokens, 7)
        self.assertEqual(result.usage.cost, 0.03)
        self.assertEqual([a["stage"] for a in result.usage.calls], ["classify"])

    async def test_cancel_during_generation_preserves_reported_charge(self):

        class Provider(Script):
            async def generate(self, *args, **kwargs):
                asyncio.current_task().cancel()
                return Metered({"text": "done"}, 5, {"inputTokens": 3, "outputTokens": 2, "cost": 0.000007})

        with self.assertRaises(asyncio.CancelledError) as cancelled:
            provider = Provider()
            await asyncio.create_task(Agent(provider).run("ready", limits={"token_budget": 100}))
        self.assertEqual(cancelled.exception.usage.cost, 0.000007)
        self.assertEqual(cancelled.exception.usage.calls[0]["stage"], "routine")

    async def test_reported_cost_of_classification_failed_generation_retry_without_answer_review(self):

        def classify():
            return Metered(
                {"classification": {"choice": "advanced"}},
                1,
                {"cost": 0.01},
            )

        provider = Script(
            Metered(ProviderFailure("transient", 0, True), 2, {"cost": 0.02}),
            Metered({"text": "done"}, 5, {"inputTokens": 3, "outputTokens": 2, "cost": 0.000007}),
            verdict=Metered("accept", 3, {"cost": 0.03}),
        )
        provider.classify = lambda question: classify()
        result = await Agent(provider).run("ready", limits={"token_budget": 100})
        self.assertEqual((result.text, result.usage.total_tokens, result.usage.cost), ("done", 8, 0.030007))
        self.assertEqual([a["stage"] for a in result.usage.calls], ["classify", "advanced", "advanced"])

    async def test_closing_stream_cancels_review_after_generation(self):
        reviewing = asyncio.Event()

        class Judge:
            async def review(self, *args, **kwargs):
                reviewing.set()
                await asyncio.Future()

        def stock():
            self.fail("unapproved read")

        model = Script(Metered({"calls": [call("stock")]}, 5, {"cost": 0.1}))
        model.review = Judge().review
        events = []
        stream = Agent(model, tools=[stock]).run_streamed("ready", limits={"token_budget": 100}, on_event=events.append)
        await anext(stream)
        await asyncio.wait_for(reviewing.wait(), 2)
        await stream.aclose()
        self.assertEqual(events[-1]["type"], "run.completed")
        self.assertEqual(events[-1]["status"], "cancelled")
        self.assertIsNone(events[-1]["total_tokens"])

    async def test_invalid_proposal_keeps_the_provider_receipt_once(self):
        # Python rejects invalid arguments. Rust rejects a non-text answer.
        for proposal in ({"calls": [{"name": "x", "args": None}]}, {"calls": [], "text": 123}):
            for reply, expected in ((Metered(proposal, 7, {"cost": 0.2}), (7, 0.2)), (proposal, (None, None))):
                events = []
                with self.assertRaises(ValueError) as failed:
                    await Agent(Script(reply)).run("red", on_event=events.append)
                usage = failed.exception.usage
                self.assertEqual((usage.total_tokens, usage.cost, len(usage.calls)), (*expected, 1))
                self.assertEqual(events[-1]["total_tokens"], usage.total_tokens)

    async def test_timed_out_review_keeps_generation_and_marks_total_unknown(self):
        def stock():
            self.fail("unapproved read")

        class Slow(Script):
            async def review(self, *args, **kwargs):
                await asyncio.Future()

        model = Slow(Metered({"calls": [call("stock")]}, 5, {"cost": 0.1}))
        with self.assertRaises(TimeoutError) as error:
            await Agent(model, tools=[stock]).run("ready", limits={"timeout_ms": 50})
        usage = error.exception.usage
        self.assertIsNone(usage.total_tokens)
        self.assertEqual([call["tokens"] for call in usage.calls], [5, None])

    async def test_reconciliation_never_reclassifies(self):
        class Journal(PendingJournal):
            def reconcile(self, proposal):
                return {"status": "completed", "text": "saved"}

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            raise ConnectionError()

        store = memory_store(Journal)
        provider = Script(
            Metered({"calls": [call("reserve")]}, 1, {"cost": 0.01}), verdict=Metered("accept", 1, {"cost": 0.01})
        )
        thread = action_thread(provider, [reserve], store=store)
        pending = await thread.run("reserve", limits={"token_budget": 100})
        with self.assertRaises(ConnectionError):
            await thread.resume(interrupt_id=pending.interrupt.id, approved=True, limits={"token_budget": 100})
        agent = Agent(classifier(self.fail), tools=[reserve], storage=store, version="1")
        resumed = agent.thread(id=thread.id)
        result = await resumed.resume(interrupt_id=pending.interrupt.id, approved=True, limits={"token_budget": 0})
        self.assertEqual(result.text, "saved")
        self.assertEqual(result.usage.total_tokens, 0)

    async def test_token_limit_stops_a_write_before_approval(self):

        @tool(kind=ToolKind.ACTION)
        def write(*, expected_version):
            self.fail("unexpected write")

        provider = Script(
            Metered({"calls": [call("write")]}, 3, {"cost": 0.2}), verdict=Metered("accept", 4, {"cost": 0.3})
        )
        agent = action_thread(provider, [write])
        result = await agent.run("write", limits={"token_budget": 7})
        self.assertEqual(result.finish_reason, "budget_exceeded")
        self.assertEqual(result.usage.total_tokens, 7)

    async def test_serial_turn_rejects_a_pair_and_accepts_a_single_retry(self):
        reads = []

        def stock(sku: str):
            reads.append(sku)
            return 1

        red = call("stock", sku="red")
        provider = Script({"calls": [red, call("stock", sku="blue")]}, {"calls": [red]}, {"text": "one"})
        result = await Agent(provider, tools=[stock]).run("red")
        self.assertEqual(result.text, "one")
        self.assertEqual(reads, ["red"])
        self.assertEqual(provider.reviews, [red])

    async def test_discarded_mixed_batch_cannot_claim_completion(self):
        def stock(sku: str):
            self.fail("read dispatched")

        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            self.fail("write dispatched")

        calls = [call("stock", sku="red"), call("stock", sku="blue"), call("reserve", sku="red")]
        for limit in (2, 3):
            provider = Script({"calls": calls}, {"text": "Reserved red."})
            result = await action_thread(provider, [stock, reserve]).run(
                "compare", limits={"max_parallel_reads": limit}
            )
            self.assertEqual(result.text, "No action taken. Could you clarify your request?")
            self.assertEqual(provider.reviews, [])

    async def test_three_reads_are_reviewed_before_dispatch(self):
        calls = [call("stock", sku=sku) for sku in ("red", "blue", "white")]
        provider = Script({"calls": calls}, {"text": "done"})
        seen = []

        def stock(sku: str):
            self.assertEqual(provider.reviews, calls)
            seen.append(sku)
            return 1

        await Agent(provider, tools=[stock]).run("compare", limits={"max_parallel_reads": 3})
        self.assertEqual(seen, ["red", "blue", "white"])

    async def test_blank_receipt_never_completes_or_repeats_a_write(self):
        writes = []

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            writes.append(True)
            return "  "

        class Journal(PendingJournal):
            def reconcile(self, call):
                return {"status": "completed", "text": "  "}

        thread = action_thread(Script({"calls": [call("reserve")]}), [reserve], store=memory_store(Journal))
        pending = await thread.run("Reserve")
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.error_code, "thread_conflict")
        self.assertEqual(
            (await thread.resume(interrupt_id=pending.interrupt.id, approved=True)).error_code, "thread_conflict"
        )
        self.assertEqual(writes, [True])

    async def test_blank_answer_is_corrected_without_model_review(self):
        provider = Script({"text": "  "}, {"text": "Hello"})
        result = await Agent(provider).run("Hi")
        self.assertEqual(result.text, "Hello")
        self.assertEqual(provider.reviews, [])

    async def test_read_results_are_captured_before_the_next_handler_reuses_them(self):
        shared = {}

        def stock(sku: str):
            shared["count"] = 1 if sku == "red" else 2
            return shared

        class Provider(Script):
            async def generate(self, question, *, history, **kwargs):
                if history:
                    self.results = history[-1]["results"]
                return next(self.steps)

        provider = Provider({"calls": [call("stock", sku="red"), call("stock", sku="blue")]}, {"text": "3"})
        result = await Agent(provider, tools=[stock]).run("Total?", limits={"max_parallel_reads": 2})
        self.assertEqual(result.text, "3")
        self.assertEqual(provider.results, [{"count": 1}, {"count": 2}])

    async def test_history_review_and_execution_share_the_original_proposal(self):
        seen = []

        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            seen.append(sku)
            return "Reserved"

        class Provider:
            def generate(self, question, **kwargs):
                item = call("reserve", sku="red")
                asyncio.get_running_loop().call_soon(item["args"].update, {"sku": "blue"})
                return {"calls": [item]}

            def review(self, question, proposal, *, history, **kwargs):
                seen.extend([history[-1]["proposal"]["calls"][0]["args"]["sku"], proposal["args"]["sku"]])
                return "accept"

        agent = action_thread(Provider(), [reserve])
        pending = await agent.run("reserve red")
        await agent.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(seen, ["red"] * 3)

    async def test_observer_cancellation_does_not_lose_the_terminal_event(self):
        for external in [False, True]:
            events, reviewing = [], asyncio.Event()

            async def observe(event):
                events.append(event)
                if event["type"] == "stage.completed" and event["stage"] == "generate":
                    reviewing.set()
                    if not external:
                        asyncio.current_task().cancel()
                    await asyncio.Event().wait()

            run = asyncio.create_task(Agent(Script({"text": "ok"})).run("hi", on_event=observe))
            await asyncio.wait_for(reviewing.wait(), 2)
            if external:
                run.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await run
            self.assertEqual([e["sequence"] for e in events], list(range(1, 5)))
            self.assertEqual([e["type"] for e in events].count("run.completed"), 1)
            self.assertEqual(events[-1]["type"], "run.completed")

    async def test_sync_cancellation_during_progress_prevents_inference(self):
        events = []

        def observe(event):
            events.append(event)
            if event["type"] == "stage.started":
                asyncio.current_task().cancel()

        with self.assertRaises(asyncio.CancelledError):
            await asyncio.create_task(Agent(None).run("hi", on_event=observe))
        self.assertEqual(events[-1]["type"], "run.completed")
        self.assertEqual(events[-1]["status"], "cancelled")

    async def test_provider_signals_drive_ordered_events_without_exposing_details(self):
        events = []
        provider = Script(ProviderFailure(status=503, retry_after_ms=0, replay_safe=True), {"text": "typed-answer"})
        result = await Agent(provider).run("private", on_event=events.append)
        self.assertEqual(result.text, "typed-answer")
        self.assertEqual([event["sequence"] for event in events], list(range(1, 7)))
        self.assertEqual(
            [event.get("status") for event in events if event["type"] == "stage.completed"],
            ["failed", "completed"],
        )
        self.assertNotIn("private", str(events))
        self.assertNotIn("typed-answer", str(events))
        provider = Script(ProviderFailure("transient", status=403, replay_safe=True))
        self.assertEqual((await Agent(provider).run("private")).finish_reason, "error")

    async def test_cancel_after_commit_recovers_without_a_second_write(self):
        committed = asyncio.Event()
        writes = []

        @tool(kind=ToolKind.ACTION)
        async def reserve(sku: str, *, expected_version):
            writes.append(sku)
            committed.set()
            await asyncio.Future()  # The downstream reply never arrives.

        class Journal(PendingJournal):
            def reconcile(self, call):
                return {"status": "completed", "text": f"Reserved {writes[0]}"}

        store = memory_store(Journal)
        provider = Script({"calls": [call("reserve", sku="red")]})
        thread = action_thread(provider, [reserve], store=store)
        pending = await thread.run("reserve red")
        run = asyncio.create_task(thread.resume(interrupt_id=pending.interrupt.id, approved=True))
        await asyncio.wait_for(committed.wait(), timeout=5)
        run.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await run
        agent = Agent(None, tools=[reserve], storage=store, version="1")
        result = await agent.thread(id=thread.id).resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.text, "Reserved red")
        self.assertEqual(writes, ["red"])

    async def test_cancelled_approval_cannot_claim_or_dispatch(self):
        events = []

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            events.append("write")
            return "Reserved"

        class Journal(PendingJournal):
            def preview(self, name, args):
                if self.saved:
                    asyncio.current_task().cancel()
                return super().preview(name, args)

            def claim(self, record):
                events.append("claim")
                return super().claim(record)

        thread = action_thread(Script({"calls": [call("reserve")]}), [reserve], store=memory_store(Journal))
        pending = await thread.run("reserve")
        with self.assertRaises(asyncio.CancelledError):
            await asyncio.create_task(thread.resume(interrupt_id=pending.interrupt.id, approved=True))
        self.assertEqual(events, [])

    async def test_followup_uses_dialogue_but_reads_fresh_stock(self):
        prior = [("old", "x" * 16384), ("赤の在庫は？", "12本です")]
        question = "今は何本？"
        reads = []

        def stock(sku: str):
            reads.append(sku)
            return 8

        class Provider:
            def generate(self, text, *, history, **kw):
                assert text == question
                assert history[0] == {"user": "赤の在庫は？", "assistant": "12本です"}
                if len(history) == 1:
                    history.clear()
                    return {"calls": [call("stock", sku="red")]}
                return {"text": f"{history[-1]['results'][0]}本です"}

            def review(self, text, proposal, *, history, **kw):
                assert history[0]["assistant"] == "12本です"
                return "accept"

        result = await Agent(Provider(), tools=[stock]).run(question, prior=prior)
        self.assertEqual(result.text, "8本です")
        self.assertEqual(reads, ["red"])

    async def test_distinct_functions_and_concurrent_requests(self):
        def stock(sku: str):
            """Count bottles."""
            return len(sku)

        async def price(sku: str):
            await asyncio.sleep(0)
            return sku.upper()

        class Provider(Script):
            async def generate(self, question, *, tools, history, tier, system):
                if not history:
                    assert tools["stock"]["description"] == "Count bottles."
                    assert tools["stock"]["parameters"]["properties"]["sku"] == {"type": "string"}
                    return {"calls": [call("stock", sku=question), call("price", sku=question)]}
                return {"text": str(history[-1]["results"])}

        agent = Agent(Provider(), tools=[stock, price])
        results = await asyncio.gather(
            agent.run("red", limits={"max_parallel_reads": 2}), agent.run("white", limits={"max_parallel_reads": 2})
        )
        self.assertEqual([r.text for r in results], ["[3, 'RED']", "[5, 'WHITE']"])

    async def test_validate_the_entire_batch_before_review_or_dispatch(self):
        calls = []

        def count(qty: int):
            calls.append(qty)

        class Quantity(IntEnum):
            SECOND = 2

        for invalid in [
            call("count", qty=Quantity.SECOND),
            call("count", qty=b"2"),
            call("missing"),
            call("count", qty=1.0),
            {**call("count", qty=2), "extra": 0},
        ]:
            provider = Script({"calls": [call("count", qty=1), invalid]})
            with self.assertRaises(ValueError):
                await Agent(provider, tools=[count]).run("count", limits={"max_parallel_reads": 2})
            self.assertEqual(provider.reviews, [])
            self.assertEqual(calls, [])

        for invalid in [
            call("count"),
            call("count", qty=True),
            call("count", qty="2"),
            call("count", qty=2, extra=0),
            call("count", qty=2**53),
            call("count", qty=-(2**53)),
        ]:
            provider = Script({"calls": [call("count", qty=1), invalid]})
            result = await Agent(provider, tools=[count]).run("count", limits={"max_steps": 1, "max_parallel_reads": 2})
            self.assertEqual(result.finish_reason, "max_steps")
            self.assertEqual(result.error_code, "exhausted")
            self.assertEqual(provider.reviews, [])
            self.assertEqual(calls, [])

    async def test_scalar_types_survive_review_and_execution(self):
        received = []

        def count(qty: int, available: bool):
            received.append((qty, available))

        args = {"qty": 2**53 - 1, "available": False}
        provider = Script({"calls": [call("count", **args)]}, {"text": "done"})
        await Agent(provider, tools=[count]).run("count")
        self.assertEqual(provider.reviews[0]["args"], args)
        self.assertEqual(received, [(2**53 - 1, False)])

    async def test_budget_stops_new_work_and_counts_the_whole_response(self):
        for cap, total in [(0, 0), (1, 2), (3, 69), (70, 71), (71, 71)]:

            @tool(kind=ToolKind.ACTION)
            def reserve(*, expected_version):
                self.fail("over-budget write")

            provider = Script(Metered({"calls": [call("reserve")]}, 67), verdict=Metered("accept", 2))
            agent = action_thread(provider, [reserve])
            provider.classify = lambda question: Metered({"classification": {}}, 2)
            result = await agent.run("reserve", limits={"token_budget": cap})
            self.assertEqual((result.finish_reason, result.usage.total_tokens), ("budget_exceeded", total))

    async def test_final_answer_needs_no_further_budget(self):
        provider = Script(Metered({"text": "12"}, 9), verdict=Metered("accept", 2))
        result = await Agent(provider).run("count", limits={"token_budget": 11})
        self.assertEqual((result.text, result.usage.total_tokens), ("12", 9))

    async def test_cost_uses_only_reports_and_never_a_partial_sum(self):
        counts = {"inputTokens": 4, "cachedInputTokens": 3, "outputTokens": 1}
        for charge, expected in [
            (counts, None),
            ({**counts, "cost": "0.2"}, 0.2),
            ({**counts, "cost": 0}, 0.0),
            ({"cost": -1}, None),
            ({}, None),
        ]:
            provider = Script(Metered({"text": "12"}, 5, charge), verdict=Metered("accept", 1, {"cost": 0.1}))
            result = await Agent(provider).run("count")
            self.assertEqual(result.usage.cost, expected)

    async def test_unknown_usage_never_looks_free(self):
        provider = Script(Metered({"text": "12"}, 5), verdict=Metered("accept", 2))
        provider.classify = lambda question: Metered(None, None)
        result = await Agent(provider).run("count")
        self.assertIsNone(result.usage.total_tokens)
        provider = Script(
            Metered({"text": "12"}, 5, {"inputTokens": 4.0, "outputTokens": 1}),
            verdict=Metered("accept", 2, {"inputTokens": 1}),
        )
        usage = (await Agent(provider).run("count")).usage
        self.assertEqual((usage.input_tokens, usage.output_tokens, usage.total_tokens), (4, 1, 5))
        provider = Script({"text": "12"})
        self.assertIsNone((await Agent(provider).run("count")).usage.total_tokens)
        result = await Agent(Script(Metered({"text": "12"}, None))).run("count", limits={"token_budget": 10})
        self.assertEqual(result.error_code, "budget_exceeded")
        self.assertIsNone(result.usage.total_tokens)
        for tokens in [-1, True, 2**53]:
            provider = Script(Metered({"text": "12"}, tokens))
            with self.assertRaises(ValueError):
                await Agent(provider).run("count", limits={"token_budget": 10})
            self.assertEqual(provider.reviews, [])

    async def test_no_write_without_explicit_approval(self):
        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            self.fail("unapproved action")

        provider = Script({"calls": [call("reserve", sku="red")]})
        thread = action_thread(provider, [reserve])
        result = await thread.run("reserve red")
        self.assertEqual(result.finish_reason, "interrupted")
        self.assertIsNone(result.text)
        for approval in [None, 1, "yes"]:
            with self.assertRaises(ValueError):
                await thread.resume(interrupt_id=result.interrupt.id, approved=approval)
        declined = await thread.resume(interrupt_id=result.interrupt.id, approved=False)
        self.assertEqual(declined.text, "Action declined. No action taken.")

    async def test_mutating_a_public_preview_cannot_change_the_approved_write(self):
        writes = []

        @tool(kind=ToolKind.ACTION)
        async def reserve(sku: str, *, expected_version):
            writes.append(sku)
            return "Reserved " + sku

        provider = Script({"calls": [call("reserve", sku="red")]})
        thread = action_thread(provider, [reserve])
        pending = await thread.run("reserve red")
        pending.interrupt.preview["changes"].clear()
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.text, "Reserved red")
        self.assertEqual(writes, ["red"])

    async def test_retry_reuses_read_and_counts_the_failure(self):
        reads, attempts = [], []

        def stock(sku: str):
            reads.append(sku)
            return 12

        class Provider(Script):
            def generate(self, question, *, history, tier, **kwargs):
                attempts.append((history, tier))
                return next(self.steps)

        provider = Provider(
            Metered({"calls": [call("stock", sku="red")]}, 3, {"cost": 0.01}),
            Metered(ProviderFailure("transient", 0, replay_safe=True), 2, {"cost": 0.02}),
            Metered({"text": "12"}, 4, {"cost": 0.01}),
            verdict=Metered("accept", 1, {"cost": 0.01}),
        )
        result = await Agent(provider, tools=[stock]).run("red")
        self.assertEqual((result.text, result.usage.total_tokens, result.usage.cost), ("12", 10, 0.05))
        self.assertEqual(reads, ["red"])
        self.assertEqual(attempts[1], attempts[2])

    async def test_context_retry_keeps_counts_and_full_review_evidence(self):
        reads = []
        raw = {"count": 12, "rows": ["赤" * 1000]}
        question = '{"results":["' + "red" * 100 + '"]}'

        def stock(sku: str):
            reads.append(sku)
            return raw if sku == "red" else 3

        class Provider:
            def generate(self, text, *, history, **kw):
                assert text == question
                if not history:
                    return {"calls": [call("stock", sku="red")]}
                result = history[1]["results"][0]
                if result == raw:
                    return ProviderFailure("context_length_exceeded", replay_safe=True)
                assert result["outputOmitted"] and result["retainedFields"] == {"count": 12}
                if len(history) == 2:
                    return {"calls": [call("stock", sku="blue")]}
                assert history[-1]["results"] == [3]
                return {"text": "15"}

            def review(self, text, proposal, *, history, **kw):
                if "text" in proposal:
                    assert history[1]["results"] == [raw]
                    assert history[-2]["results"] == [3]
                return "accept"

        result = await Agent(Provider(), tools=[stock]).run(question)
        self.assertEqual(result.text, "15")
        self.assertEqual(reads, ["red", "blue"])

    async def test_budget_and_review_failures_prevent_approval(self):
        failure = Metered(ProviderFailure("transient", 0, replay_safe=True), 4)
        stopped = await Agent(Script(failure)).run("red", limits={"token_budget": 4})
        self.assertEqual(stopped.finish_reason, "budget_exceeded")

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            self.fail("unexpected write")

        provider = Script({"calls": [call("reserve")]}, verdict=failure)
        agent = action_thread(provider, [reserve])
        self.assertEqual((await agent.run("reserve")).finish_reason, "error")
        self.assertEqual(len(provider.reviews), 1)

    async def test_no_retry_on_uncertain_write(self):
        writes = []

        @tool(kind=ToolKind.ACTION)
        def reserve(*, expected_version):
            writes.append(1)
            raise OSError("receipt unavailable")

        provider = Script({"calls": [call("reserve")]})
        agent = action_thread(provider, [reserve])
        pending = await agent.run("reserve")
        with self.assertRaises(OSError):
            await agent.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(writes, [1])

    async def test_journal_never_redispatches_a_claimed_write(self):
        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            self.fail("unexpected dispatch")

        class Journal(PendingJournal):
            lookups = 0

            def claim(self, record):
                self.saved = record
                return False  # Another request acquired the same key.

            async def reconcile(self, call):
                self.lookups += 1
                return {"status": self.outcome, "text": "  "}

        journal = Journal()
        store = memory_store(lambda: journal)
        proposal = {"calls": [call("reserve", sku="red")]}
        thread = action_thread(Script(proposal), [reserve], store=store)
        pending = await thread.run("red")
        result = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(result.error_code, "thread_conflict")
        denied = (
            await Agent(None, storage=store)
            .thread(id=thread.id)
            .resume(interrupt_id=pending.interrupt.id, approved=True)
        )
        self.assertEqual(denied.error_code, "thread_conflict")
        from unittest.mock import patch

        with patch.dict(journal.saved["call"], args={"sku": 42}):
            self.assertEqual(
                (await thread.resume(interrupt_id=pending.interrupt.id, approved=True)).error_code, "thread_conflict"
            )
        for outcome, expected in [
            ("unknown", "error"),
            ("completed", "error"),
            ("not_executed", "completed"),
        ]:
            journal.outcome = outcome
            recovered = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
            self.assertEqual(recovered.finish_reason, expected)
            self.assertEqual(recovered.action_status, "not_executed" if outcome == "not_executed" else None)
        replay = await thread.resume(interrupt_id=pending.interrupt.id, approved=True)
        self.assertEqual(replay.action_status, "not_executed")
        self.assertEqual(journal.lookups, 3)

    async def test_argument_correction_cannot_switch_to_a_write(self):
        def stock(sku: str):
            self.fail("rejected read")

        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            self.fail("unexpected write")

        class Provider(Script):
            def review(self, question, proposal, **context):
                return "arguments" if proposal["name"] == "stock" else "accept"

        provider = Provider({"calls": [call("stock", sku="blue")]}, {"calls": [call("reserve", sku="red")]})
        agent = action_thread(provider, [stock, reserve])
        with self.assertRaises(ValueError):
            await agent.run("count red")

    async def test_a_failed_read_waits_for_its_sibling(self):
        completed = []

        async def count(sku: str):
            if sku == "blue":
                raise OSError("unavailable")
            await asyncio.sleep(0)
            completed.append(sku)

        provider = Script({"calls": [call("count", sku="blue"), call("count", sku="red")]})
        with self.assertRaises(OSError):
            await Agent(provider, tools=[count]).run("compare", limits={"max_parallel_reads": 2})
        self.assertEqual(completed, ["red"])

    async def test_answer_finishes_without_a_second_proposal(self):
        def stock(sku: str):
            return 12

        @tool(kind=ToolKind.ACTION)
        def reserve(sku: str, *, expected_version):
            self.fail("unexpected write")

        provider = Script(
            {"calls": [call("stock", sku="red")]}, {"text": "12"}, {"calls": [call("reserve", sku="red")]}
        )
        result = await action_thread(provider, [stock, reserve]).run("count red")
        self.assertEqual(result.text, "12")
        self.assertEqual(provider.reviews, [call("stock", sku="red")])

    async def test_eligible_tiers_are_per_turn_and_never_downgraded(self):
        tiers = []

        class Provider(Script):
            def generate(self, question, *, tier, **context):
                tiers.append(tier)
                return {"text": "" if len(tiers) < 3 else "12"}

        provider = Provider(verdict="retry")
        decisions = iter(
            [
                {"eligible": ["routine", "advanced"]},
                {"classification": None},
                {"needsReasoning": True, "eligible": ["routine"]},
            ]
        )
        provider.classify = lambda question: next(decisions)
        agent = Agent(provider)
        await agent.run("count", limits={"max_steps": 3})
        await agent.run("count", limits={"max_steps": 1})
        with self.assertRaisesRegex(ValueError, "no eligible model"):
            await agent.run("count")
        self.assertEqual(tiers, ["routine", "advanced", "advanced", "reasoning"])

    async def test_reject_ambiguous_registration(self):
        def count(qty: int):
            return qty

        def raw(qty):
            return qty

        with self.assertRaises(ValueError):
            Agent(Script(), tools=[count, count])
        with self.assertRaises(TypeError):
            Agent(Script(), tools=[raw])


if __name__ == "__main__":
    unittest.main()
