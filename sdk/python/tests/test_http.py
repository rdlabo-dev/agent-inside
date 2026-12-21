"""Exercise the Starlette adapter in-process, with no network or model credentials."""

import asyncio
import json
import unittest
from pathlib import Path

import httpx2
from agent_inside import Agent, tool
from starlette.applications import Starlette
from starlette.routing import Route
from test_journeys import Model, update
from thread_store import memory_store

RECOVERY = json.loads((Path(__file__).resolve().parents[3] / "test/fixtures/http-recovery.json").read_text())


class ChatHTTP(unittest.IsolatedAsyncioTestCase):
    def client(self, agent, options):
        async def chat(request):
            return await agent.handle(request, **options)

        app = Starlette(routes=[Route("/chat", chat, methods=["POST"])])
        return httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="https://test")

    async def test_confirmation_retry_distinguishes_unknown_from_not_executed(self):
        writes = []
        receipts = iter(["unknown", "not_executed"])

        @tool(
            preview=lambda guests: dict(summary="Change?", revision="v1", changes={}),
            reconcile=lambda *, idempotency_key: dict(status=next(receipts)),
        )
        def change(guests: int, *, expected_version, idempotency_key):
            """Change a reservation."""
            writes.append(idempotency_key)
            raise ConnectionError

        model = Model({"calls": [{"name": "change", "args": {"guests": 4}}]})
        agent = Agent(model, tools=[change], storage=memory_store(), version="1")
        async with self.client(agent, {"session": {}}) as client:
            offer = await client.post("/chat", json={"message": "Change to four"})
            choice = {"interruptId": offer.json()["meta"]["interrupt"]["interruptId"], "approved": True}
            failed = await client.post("/chat", json=choice)
            self.assertEqual(failed.status_code, 500)
            unknown = await client.post("/chat", json=choice)
            self.assertEqual(unknown.status_code, 409)
            self.assertEqual(unknown.json()["code"], "thread_conflict")
            confirmed = await client.post("/chat", json=choice)
            self.assertEqual(confirmed.status_code, 200)
            self.assertEqual(confirmed.json()["meta"]["actionStatus"], "not_executed")
            self.assertEqual(confirmed.json()["data"]["finishReason"], "completed")
            self.assertEqual(len(writes), 1)

    async def test_negotiate_response(self):
        cases = Path(__file__).resolve().parents[3] / "test/fixtures/http-accept.json"
        for accept, expected in json.loads(cases.read_text()):
            with self.subTest(accept=accept):
                async with self.client(Agent(Model({"text": "ok"})), {}) as client:
                    response = await client.post("/chat", json={"message": "hello"}, headers={"accept": accept})
                    self.assertEqual(response.headers["content-type"].partition(";")[0], expected)

    async def send(self, client, accept, message):
        response = await client.post("/chat", json={"message": message}, headers={"accept": accept})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        if accept == "application/json":
            return response.json()
        events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
        for event in events[:-1]:
            self.assertEqual(set(event), {"stage"})
        self.assertEqual(response.text.count("event: reply"), 1)
        return events[-1]

    async def test_create_continue_and_one_off(self):
        for accept in ("application/json", "text/event-stream"):
            model = Model({"text": "four"}, {"text": "six"}, {"text": "alone"})
            options = {"session": {}}
            store = memory_store()
            async with self.client(Agent(model, storage=store), options) as client:
                opened = await self.send(client, "application/json", "table")
                options.clear()
                options["thread_id"] = opened["meta"]["threadId"]
                self.assertTrue(options["thread_id"])
                resumed = await self.send(client, accept, "again")
                self.assertEqual(
                    resumed, {"data": {"text": "six", "finishReason": "completed"}, "meta": opened["meta"]}
                )
                self.assertEqual(model.requests[1]["history"], [{"user": "table", "assistant": "four"}])
                options.clear()
                one = await self.send(client, accept, "single")
                self.assertEqual(
                    one,
                    {
                        "data": {"text": "alone", "finishReason": "completed"},
                        "meta": {"threadId": None, "usage": {"totalTokens": None}},
                    },
                )
                self.assertFalse(model.requests[2]["history"])
                self.assertEqual(len(store.records), 1)

    async def test_external_history_requires_an_explicit_run(self):
        model = Model({"text": "unexpected"})
        async with self.client(Agent(model), {"prior": [("private", "answer")]}) as client:
            with self.assertRaises(TypeError):
                await client.post("/chat", json={"message": "hello"})
        self.assertFalse(model.requests)

    async def test_host_session_commits_first_id_and_drops_stale_ids_without_replay(self):
        model = Model({"text": "four"}, {"text": "six"})
        session = {}
        options = {"session": session}
        async with self.client(Agent(model), options) as client:
            headers = {"accept": "text/event-stream"}
            invalid = await client.post("/chat", json={}, headers=headers)
            self.assertEqual(invalid.status_code, 400)
            self.assertEqual(session, {})
            first = await client.post("/chat", json={"message": "table"}, headers=headers)
            self.assertEqual(first.json()["meta"]["threadId"], session["thread_id"])
            second = await self.send(client, "text/event-stream", "again")
            self.assertEqual(second["meta"]["threadId"], session["thread_id"])
            for key in RECOVERY["staleIds"]:
                session["thread_id"] = key
                stale = await client.post("/chat", json={"message": "again"}, headers=headers)
                self.assertEqual(dict(status=stale.status_code, code=stale.json()["code"]), RECOVERY["missing"])
                self.assertEqual(session, {})
            self.assertEqual(len(model.requests), 2)
            options["thread_id"] = "another"
            with self.assertRaises(TypeError):
                await client.post("/chat", json={"message": "table"})

    async def test_deadline_includes_waiting_for_the_request_body(self):
        async def slow_body():
            await asyncio.sleep(1)
            yield b'{"message":"late"}'

        model = Model({"text": "unexpected"})
        async with self.client(Agent(model), {"limits": {"timeout_ms": 20}}) as client:
            response = await client.post("/chat", content=slow_body(), headers={"content-type": "application/json"})
            self.assertEqual(dict(status=response.status_code, code=response.json()["code"]), RECOVERY["deadline"])
            self.assertFalse(model.requests)

    async def test_public_interrupt_and_session_decision(self):
        for accept in ("application/json", "text/event-stream"):
            model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
            ctx = dict(revision="v1", writes=[])
            agent = Agent(model, tools=[update], storage=memory_store(), version="1")
            async with self.client(agent, {"context": ctx}) as client:
                data = await self.send(client, accept, "change")
                thread_id = data["meta"]["threadId"]
                key = data["meta"]["interrupt"]["interruptId"]
                expires = data["meta"]["interrupt"]["expiresAt"]
                self.assertGreater(expires, 0)
                self.assertTrue(key)
                self.assertEqual(
                    data,
                    {
                        "data": {"text": "Change seats"},
                        "meta": {
                            "threadId": thread_id,
                            "usage": {"totalTokens": None},
                            "interrupt": {
                                "interruptId": key,
                                "expiresAt": expires,
                                "summary": "Change seats",
                                "changes": {"guests": {"after": 4}},
                            },
                        },
                    },
                )
                for extra in ({"threadId": thread_id}, {"interruptId": key, "approved": True}, {"context": ctx}):
                    response = await client.post(
                        "/chat", json={"message": "approve", **extra}, headers={"accept": accept}
                    )
                    self.assertEqual(response.status_code, 400)
                async with self.client(agent, {"thread_id": thread_id, "context": ctx}) as pending_client:
                    blocked = await pending_client.post(
                        "/chat", json={"message": "approve"}, headers={"accept": accept}
                    )
                    self.assertEqual(blocked.status_code, 409)
                    self.assertEqual(blocked.json()["code"], "thread_conflict")
                self.assertFalse(ctx["writes"])
                self.assertEqual(len(model.requests), 1)
                restored = agent.thread(id=thread_id)
                offer = await restored.pending(context=ctx)
                self.assertEqual(offer.to_dict(), data["meta"]["interrupt"])
                self.assertEqual(offer.preview["summary"], "Change seats")
                self.assertNotIn("revision", offer.preview)
                self.assertIsNone(await agent.thread(id="unknown").pending(context=ctx))
                self.assertEqual(len(model.requests), 1)
                choice = {"interruptId": key, "approved": True}
                self.assertEqual((await client.post("/chat", json=choice)).status_code, 400)
                options = {"thread_id": thread_id, "context": ctx}
                async with self.client(agent, {**options, "thread_id": "missing"}) as other:
                    self.assertEqual((await other.post("/chat", json=choice)).status_code, 404)
                async with self.client(agent, options) as saved:
                    for extra in (
                        {"message": "yes"},
                        {"threadId": thread_id},
                        {"approved": 1},
                        {"approved": "yes"},
                        {"interruptId": " "},
                        {"context": {}},
                    ):
                        response = await saved.post("/chat", json={**choice, **extra})
                        self.assertEqual(response.status_code, 400)
                    self.assertFalse(ctx["writes"])
                    for _ in range(2):
                        response = await saved.post("/chat", json=choice, headers={"accept": accept})
                        self.assertEqual(response.status_code, 200)
                        self.assertEqual(response.json()["data"]["finishReason"], "completed")
                        self.assertEqual(
                            response.json()["meta"],
                            {"threadId": thread_id, "usage": {"totalTokens": 0}, "actionStatus": "completed"},
                        )
                    self.assertIsNone(await restored.pending(context=ctx))
                    self.assertEqual(ctx["writes"], [4])
                    self.assertEqual(len(model.requests), 1)

    async def test_revised_preview_needs_a_new_click(self):
        model = Model({"calls": [{"name": "update", "args": {"guests": 4}}]})
        agent = Agent(model, tools=[update], storage=memory_store(), version="1")
        options = {"session": {}, "context": dict(revision="v1", writes=[])}
        async with self.client(agent, options) as client:
            first = await client.post("/chat", json={"message": "change"})
            meta = first.json()["meta"]
            self.assertEqual(options["session"]["thread_id"], meta["threadId"])
            first_choice = {"interruptId": meta["interrupt"]["interruptId"], "approved": True}
            options["context"] = dict(revision="v2", writes=[])
            changed = await client.post("/chat", json=first_choice)
            new_id = changed.json()["meta"]["interrupt"]["interruptId"]
            self.assertNotEqual(first_choice["interruptId"], new_id)
            self.assertEqual((await client.post("/chat", json=first_choice)).status_code, 400)
            for _ in range(2):
                declined = await client.post("/chat", json={"interruptId": new_id, "approved": False})
                self.assertEqual(declined.json()["data"]["finishReason"], "completed")
            self.assertFalse(options["context"]["writes"])
            self.assertEqual(len(model.requests), 1)

    async def test_decisions_require_versioned_actions(self):
        model = Model()
        for agent in (
            Agent(model),
            Agent(model, tools=[update], storage=memory_store()),
            Agent(model, storage=memory_store(), version="v1"),
        ):
            async with self.client(agent, {"thread_id": "saved"}) as client:
                response = await client.post("/chat", json={"interruptId": "i", "approved": True})
                self.assertEqual(response.status_code, 400)
        self.assertFalse(model.requests)

    async def test_errors_before_progress_keep_their_http_status(self):
        for accept in ("application/json", "text/event-stream"):
            for code, status, options in (
                ("thread_not_found", 404, {"thread_id": "missing"}),
                ("budget_exceeded", 429, {"limits": {"token_budget": 0}}),
                ("exhausted", 422, {"limits": {"max_steps": 0}}),
            ):
                for store in (None, memory_store()):
                    model = Model()
                    agent = Agent(model, storage=store)
                    async with self.client(agent, options) as client:
                        response = await client.post("/chat", json={"message": "hello"}, headers={"accept": accept})
                    self.assertEqual(response.status_code, status)
                    self.assertEqual(response.headers["cache-control"], "no-store")
                    self.assertEqual(set(response.json()), {"code", "message"})
                    self.assertEqual(response.json()["code"], code)
                    self.assertFalse(model.requests)

    async def test_only_sdk_thread_errors_are_not_found(self):
        store = memory_store()
        store.records["a"] = {"id": "a", "scope": "another"}
        agent = Agent(Model(), storage=store)
        async with self.client(agent, {"thread_id": "a"}) as client:
            response = await client.post("/chat", json={"message": "hello"})
            self.assertEqual(response.status_code, 404)
            self.assertEqual(response.json()["code"], "thread_not_found")

        def broken_store(key):
            raise PermissionError("private app error")

        for accept in ("application/json", "text/event-stream"):
            async with self.client(Agent(Model(), storage=broken_store), {"thread_id": "a"}) as client:
                response = await client.post("/chat", json={"message": "hello"}, headers={"accept": accept})
                self.assertEqual(response.status_code, 500)
                self.assertEqual(response.json()["code"], "internal_error")
                self.assertNotIn("private", response.text)

    async def test_runtime_errors_are_safe_after_progress(self):
        from agent_inside import ProviderFailure

        class BrokenModel:
            def generate(self, *args, **kwargs):
                raise PermissionError("private app error")

        class SlowModel:
            async def generate(self, *args, **kwargs):
                await asyncio.sleep(1)

        for model, code, status in (
            (Model(*[ProviderFailure("thread_not_found")] * 2), "unavailable", 503),
            (Model(*[ProviderFailure(status=429)] * 2), "rate_limited", 429),
            (BrokenModel(), "internal_error", 500),
            (SlowModel(), RECOVERY["deadline"]["code"], RECOVERY["deadline"]["status"]),
        ):
            options = {"limits": {"timeout_ms": 100}} if isinstance(model, SlowModel) else {}
            async with self.client(Agent(model), options) as client:
                response = await client.post("/chat", json={"message": "hello"})
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["code"], code)
                self.assertNotIn("private", response.text)
                response = await client.post(
                    "/chat", json={"message": "hello"}, headers={"accept": "text/event-stream"}
                )
                self.assertEqual(response.status_code, 200)
                last = response.text.strip().split("\n\n")[-1]
                self.assertTrue(last.startswith("event: error\ndata: "))
                data = json.loads(last.split("data: ")[1])
                self.assertEqual(set(data), {"status", "code", "message"})
                self.assertEqual((data["status"], data["code"]), (status, code))
                self.assertNotIn("private", response.text)

    async def test_local_id_resolves_on_run_and_failures_do_not_evict_history(self):
        model = Model({"text": "four"}, {"text": "six"})
        agent = Agent(model)
        first = agent.thread()
        reopened = agent.thread(id=first.id)
        await first.run("table")
        for _ in range(100):
            await agent.thread().run("blocked", limits={"max_steps": 0})
        result = await reopened.run("again")
        self.assertEqual(result.text, "six")
        self.assertEqual(model.requests[1]["history"], [{"user": "table", "assistant": "four"}])

    async def test_sse_and_host_observer_both_receive_completion(self):
        seen = []
        async with self.client(Agent(Model({"text": "ok"})), {"on_event": seen.append}) as client:
            result = await self.send(client, "text/event-stream", "hello")
        self.assertEqual(result["data"]["text"], "ok")
        self.assertEqual(seen[0]["type"], "run.started")
        self.assertEqual(seen[-1]["type"], "run.completed")
        self.assertNotIn("result", seen[-1])
