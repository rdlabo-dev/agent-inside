"""Public, per-turn controls with an offline model."""

import asyncio
import json
import unittest

from agent_inside import Agent, ProviderFailure, ToolKind, tool
from thread_store import action_thread


class Invocation(unittest.IsolatedAsyncioTestCase):
    async def test_private_preview_is_not_a_chat_tool(self):
        @tool(kind=ToolKind.ACTION, preview=lambda: self.fail("private"))
        def change(*, expected_version):
            self.fail("write")

        class Model:
            def generate(self, question, *, tools, **kw):
                self.offered = list(tools)
                return {"text": "done"}

        model = Model()
        await Agent(model, tools=[change]).run("quote")
        self.assertNotIn("preview_change", model.offered)

    async def test_preview_access_controls_the_entire_action(self):
        calls = []

        @tool(kind=ToolKind.READ, enabled=lambda ctx: ctx["view"])
        def quote(count: int):
            calls.append("quote")
            return dict(summary="Order", revision="v1", changes={"cost": {"after": count}})

        @tool(kind=ToolKind.ACTION, enabled=lambda ctx: ctx["edit"], preview=quote)
        def order(count: int, *, expected_version):
            calls.append("write")
            return "Ordered"

        class Model:
            def generate(self, question, *, tools, **kw):
                if question == "hidden":
                    self.offered = list(tools)
                    return {"text": "hidden"}
                return {"calls": [{"name": "order", "args": {"count": 5}}]}

            def review(self, *args, **kw):
                return "accept"

        model = Model()
        hidden = {"view": False, "edit": True}
        await action_thread(model, [order]).run("hidden", context=hidden)
        self.assertEqual(model.offered, [])
        thread = action_thread(model, [order])
        turn = await thread.run("order", context={"view": True, "edit": True})
        denied = await thread.resume(interrupt_id=turn.interrupt.id, approved=True, context=hidden)
        self.assertEqual(denied.error_code, "thread_not_found")
        self.assertEqual(calls, ["quote"])

    async def test_prior_validated_and_detached_before_classification(self):
        prior = [["question", "original"]]

        class Model:
            def classify(self, question):
                prior[0][1] = "changed"
                return {"classification": None}

            def generate(self, question, *, history, **kwargs):
                return {"text": history[0]["assistant"]}

        agent = Agent(Model())
        for invalid in ({}, [["one"]], [("q", 42)]):
            with self.assertRaises(ValueError):
                await agent.run("invalid", prior=invalid)
        self.assertEqual(prior[0][1], "original")
        self.assertEqual((await agent.run("valid", prior=prior)).text, "original")

    async def test_ephemeral_data_is_only_in_generation_for_the_current_turn(self):
        requests = []

        class Model:
            def generate(self, question, **options):
                requests.append(options)
                return {"text": "ok"}

        thread = Agent(Model()).thread()
        first = await thread.run("now", ephemeral={"selection": "temporary-42"})
        await thread.run("next")
        self.assertIn("temporary-42", str(requests[0]["history"]))
        self.assertNotIn("temporary-42", str([first.trace, requests[1]]))
        for invalid in ([], {"n": float("inf")}, {"data": "酒" * 6000}):
            with self.assertRaises(ValueError):
                await thread.run("invalid", ephemeral=invalid)
        self.assertEqual(len(requests), 2)

    async def test_limits_before_inference_and_retry(self):
        calls = []

        class Model:
            def generate(self, question, *, max_output_tokens, **options):
                calls.append(max_output_tokens)
                return ProviderFailure(reason="transient", replay_safe=True)

        agent = Agent(Model())
        for invalid in ({"bad_key": 1}, {"max_tokens": True}, {"timeout_ms": 0}, {"max_tool_output_bytes": 127}):
            with self.assertRaises(ValueError):
                await agent.run("bad", limits=invalid)
        with self.assertRaises(TypeError):
            await agent.run("bad", max_tokens=5)
        for invalid in [True, -1, 1.5, "1", 2**53]:
            with self.assertRaises(ValueError):
                await agent.run("bad", limits={"token_budget": invalid})
        with self.assertRaises(TypeError):
            await agent.run("bad", budget={})
        result = await agent.run("now", limits={"max_output_tokens": 10, "max_retries": 0})
        self.assertEqual(result.finish_reason, "unavailable")
        self.assertEqual(calls, [10])

    async def test_timeout_includes_the_thread_queue(self):
        class Model:
            async def generate(self, question, **options):
                await asyncio.Event().wait()

        thread = Agent(Model()).thread()
        async with thread._lock:
            with self.assertRaises(TimeoutError):
                await thread.run("queued", limits={"timeout_ms": 5})

    async def test_oversize_result_is_omitted_instead_of_partially_returned(self):
        def stock() -> str:
            return "private-" * 100

        class Model:
            def generate(self, question, *, history, **options):
                if not history:
                    return {"calls": [{"name": "stock", "args": {}}]}
                return {"text": json.dumps(history[-1]["results"])}

            def review(self, *args, **options):
                return "accept"

        result = await Agent(Model(), tools=[stock]).run("stock", limits={"max_tool_output_bytes": 128})
        self.assertTrue(json.loads(result.text)[0]["outputOmitted"])
        self.assertNotIn("private-", result.text)
