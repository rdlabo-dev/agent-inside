"""Run against the installed wheel. No paid calls."""

import json
import unittest
from pathlib import Path
from typing import TypedDict
from unittest.mock import AsyncMock

from agent_inside import Agent, Metered, ProviderFailure
from agent_inside.providers import chat


def call(name, args):
    return {"id": "call1", "type": "function", "function": {"name": name, "arguments": args}}


def reply(message, reason="tool_calls"):
    return {
        "choices": [{"message": message, "finish_reason": reason}],
        "usage": {"total_tokens": 10, "prompt_tokens": 8, "completion_tokens": 2, "cost": "0.01"},
    }


class ChatTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.create = AsyncMock()
        self.provider = chat(self.create, model="gen", reviewer="judge")

    def test_reject_sync_before_call(self):
        def sync(**kwargs):
            self.fail("must not send")

        with self.assertRaises(TypeError):
            chat(sync, model="gen")
        for args in ({"model": " "}, {"model": "gen", "reviewer": ""}):
            with self.assertRaises(ValueError):
                chat(self.create, **args)

    async def test_async_client_object(self):
        class Client:
            async def __call__(self, **kwargs):
                return reply({"content": "Hello"}, "stop")

        result = await Agent(chat(Client(), model="gen")).run("Hi")
        self.assertEqual(result.text, "Hello")

    async def test_malformed_review_stops_before_lookup(self):
        reads = []

        def stock(sku: str) -> int:
            reads.append(sku)
            return 12

        for arguments in ('{"choice":"accept","retry":true}', '{"choice":"retry","choice":"accept"}'):
            with self.subTest(arguments=arguments):
                reads.clear()
                self.create.side_effect = [
                    reply({"tool_calls": [call("stock", '{"sku":"red"}')]}),
                    reply({"tool_calls": [call("decide", arguments)]}),
                    reply({"content": "12 bottles"}, "stop"),
                ]
                result = await Agent(self.provider, tools=[stock]).run("Red stock?")
                self.assertEqual(reads, [])
                self.assertEqual(result.error_code, "invalid_response")
                self.assertEqual(result.usage.total_tokens, 20)
                self.assertEqual(result.usage.cost, 0.02)

    async def test_timeout(self):
        self.create.side_effect = TimeoutError()
        result = await self.provider.generate("?", tools={}, history=[], tier="routine", system="test")
        self.assertEqual(result.reason, "timeout")

    async def test_business_date_reaches_generation_and_review_only_for_this_turn(self):
        dates = []

        def reservations(date: str) -> int:
            dates.append(date)
            return 7

        accept = reply({"tool_calls": [call("decide", '{"choice":"accept"}')]})
        self.create.side_effect = [
            reply({"tool_calls": [call("reservations", '{"date":"2026-12-20"}')]}),
            accept,
            reply({"content": "7"}, "stop"),
            reply({"content": "Which date?"}, "stop"),
        ]
        thread = Agent(self.provider, tools=[reservations]).thread()
        facts = "Business date: 2026-12-19 (Saturday). Weeks start Monday."
        result = await thread.run("明日の予約は何件？", instructions=facts)
        self.assertEqual(result.text, "7")
        await thread.run("明日は？")
        self.assertEqual(dates, ["2026-12-20"])
        messages = [request.kwargs["messages"] for request in self.create.call_args_list]
        self.assertEqual(len(messages), 4)
        for turn in messages[:3]:
            self.assertEqual(turn[0]["role"], "system")
            self.assertIn(facts, turn[0]["content"])
            self.assertNotIn(facts, str(turn[1:]))
        self.assertNotIn(facts, str(messages[3:]))

    async def test_invalid_instructions_fail_before_inference(self):
        with self.assertRaisesRegex(TypeError, "instructions"):
            await Agent(self.provider).run("Today?", instructions={"date": "2026-12-19"})
        self.create.assert_not_called()

    async def test_parallel_hint_tracks_the_turn_limit(self):
        def stock(sku: str):
            return 1

        for limit in (None, 3):
            self.create.side_effect = [
                reply({"content": "done"}, "stop"),
                reply({"tool_calls": [call("decide", '{"choice":"accept"}')]}),
            ]
            limits = {"max_steps": 1}
            if limit is not None:
                limits["max_parallel_reads"] = limit
            await Agent(self.provider, tools=[stock]).run("stock", limits=limits)
            (generation,) = [r.kwargs for r in self.create.call_args_list]
            self.assertEqual(generation["parallel_tool_calls"], limit == 3)

            self.create.reset_mock()

    async def test_reviewed_stock(self):
        def stock(sku: str) -> int:
            """Count stock for a product."""
            self.assertEqual(sku, "red")
            return 12

        class Store(TypedDict):
            storeId: str
            name: str
            id: str

        def stores() -> list[Store]:
            return []

        def tags() -> list[str]:
            return []

        accept = reply({"tool_calls": [call("decide", '{"choice":"accept"}')]})
        self.create.side_effect = [
            reply({"tool_calls": [call("stock", '{"sku":"red"}')]}),
            accept,
            reply({"content": "12 bottles"}, "stop"),
        ]
        result = await Agent(self.provider, tools=[stores, stock, tags]).run("Red stock?")
        self.assertEqual(result.text, "12 bottles")
        self.assertEqual(result.usage.total_tokens, 30)
        self.assertEqual(result.usage.input_tokens, 24)
        self.assertEqual(result.usage.output_tokens, 6)
        self.assertEqual(result.usage.cost, 0.03)
        bodies = [request.kwargs for request in self.create.call_args_list]
        self.assertEqual([b["model"] for b in bodies], ["gen", "judge", "gen"])
        self.assertIn("stock", [t["function"]["name"] for t in bodies[0]["tools"]])
        state = json.loads(bodies[1]["messages"][-1]["content"])
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/read-signatures.json"
        self.assertEqual(state["tools"], json.loads(fixture.read_text()))
        self.assertEqual(state["question"], "Red stock?")
        self.assertEqual(state["tool"]["description"], "Count stock for a product.")
        self.assertEqual(state["proposal"]["args"], {"sku": "red"})
        self.assertNotIn("outputSchema", state["tool"])
        self.assertIn("12", str(bodies[2]["messages"]))

    async def test_error_preserves_reported_usage(self):
        self.create.return_value = {
            "error": {"message": "busy", "code": "limit"},
            "usage": {"prompt_tokens": 7, "cost": "0.05"},
        }
        result = await self.provider.generate("?", tools={}, history=[], tier="routine", system="test")
        self.assertIsInstance(result, Metered)
        self.assertEqual(result.value.code, "limit")
        self.assertEqual(result.charge["inputTokens"], 7)
        self.assertEqual(result.charge["cost"], "0.05")
        self.assertIsNone(result.tokens)

    async def test_missing_total_preserves_cost_on_invalid_arguments(self):
        body = reply({"tool_calls": [call("stock", "{")]})
        body["usage"] = {"cost": 0.03}
        self.create.return_value = body
        result = await self.provider.generate(
            "?",
            tools={"stock": {"parameters": {}, "description": ""}},
            history=[],
            tier="routine",
            system="test",
        )
        self.assertIsInstance(result.value, ProviderFailure)
        self.assertEqual(result.charge["cost"], 0.03)
        self.assertIsNone(result.tokens)

    async def test_stream_skips_separate_reviewer_for_ordinary_replies(self):
        judge = chat(AsyncMock(), model="review")
        self.create.return_value = reply({"content": "final answer"}, "stop")

        class Model:
            generate = self.provider.generate
            review = judge.review

        agent = Agent(Model())
        events = [event async for event in agent.run_streamed("White?", prior=[("Red?", "12")], run_id="run-1")]
        self.assertTrue(all(event["run_id"] == "run-1" for event in events))
        self.assertNotIn("final answer", str(events[:-1]))
        self.assertEqual(events[-1]["result"].text, "final answer")
        self.assertEqual(events[-1]["status"], "completed")
        (a,) = self.create.call_args_list
        self.assertEqual([m["role"] for m in a.kwargs["messages"]], ["system", "user", "assistant", "user"])

    async def test_invalid_calls_and_verdicts(self):
        self.create.side_effect = [
            reply({"tool_calls": [call("stock", "{}")]}, "length"),
            reply({"tool_calls": [call("stock", "{")]}),
            reply({"tool_calls": [call("decide", '{"choice":"accept"}')]}),
        ]
        for _ in range(2):
            result = await self.provider.generate("?", tools={}, history=[], tier="routine", system="test")
            self.assertIsInstance(result, Metered)
            self.assertIsInstance(result.value, ProviderFailure)
        result = await self.provider.review(
            "?", {"text": "answer"}, tools={}, history=[], rubric={"criteria": {"retry": "retry"}}
        )
        self.assertIsInstance(result.value, ProviderFailure)


if __name__ == "__main__":
    unittest.main()
