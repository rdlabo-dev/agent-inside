"""Exercise real SDK serialization with a local HTTP transport only."""

import json
import os
import unittest
from importlib.util import find_spec
from unittest.mock import patch

from agent_inside import Agent
from agent_inside.providers import chat


def completion(name=None, arguments=None):
    message = {"role": "assistant", "content": "12 bottles"}
    if name:
        function = {"name": name, "arguments": json.dumps(arguments)}
        message.update(content=None, tool_calls=[{"id": "c1", "type": "function", "function": function}])
    return {
        "id": "gen-test",
        "created": 1,
        "object": "chat.completion",
        "model": "test",
        "choices": [{"index": 0, "message": message, "finish_reason": "tool_calls" if name else "stop"}],
        "usage": {"prompt_tokens": 8, "completion_tokens": 2, "total_tokens": 10, "cost": 0.01},
    }


@unittest.skipUnless(find_spec("openai"), "install openai to exercise the SDK")
class ChatSDKTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import httpx2
        from openai import AsyncOpenAI

        self.requests = []
        self.reads = []
        self.verdict = "accept"

        def respond(request):
            payload = json.loads(request.content)
            self.requests.append(payload)
            if payload.get("tool_choice"):
                if self.verdict == "malformed":
                    return httpx2.Response(200, headers={"content-type": "application/json"}, content=b"busy")
                if self.verdict is None:
                    return httpx2.Response(
                        429,
                        headers={"retry-after": "0.25"},
                        json={
                            "error": {"message": "busy"},
                            "usage": {"cost": 0.03},
                        },
                    )
                body = completion("decide", {"choice": self.verdict})
            else:
                body = completion() if self.reads else completion("stock", {"sku": "red"})
            return httpx2.Response(200, json=body)

        http = httpx2.AsyncClient(transport=httpx2.MockTransport(respond), trust_env=False)
        self.client = AsyncOpenAI(
            base_url="https://example.invalid/v1", api_key="test", max_retries=0, http_client=http
        )
        self.addAsyncCleanup(self.client.close)
        self.model = chat(self.client.chat.completions.create, model="gen", reviewer="judge")

    async def stock_run(self, model):
        def stock(sku: str) -> int:
            self.reads.append(sku)
            return 12

        return await Agent(model, tools=[stock]).run("Stock?", limits={"max_output_tokens": 100})

    async def test_openai(self):
        result = await self.stock_run(self.model)
        self.assertEqual(self.reads, ["red"])
        self.assertEqual(result.text, "12 bottles")
        self.assertEqual(result.usage.total_tokens, 30)
        self.assertEqual(result.usage.cost, 0.03)
        self.assertEqual([r["model"] for r in self.requests], ["gen", "judge", "gen"])
        self.assertEqual(self.requests[0]["max_completion_tokens"], 100)
        self.assertEqual(self.requests[1]["tool_choice"]["function"]["name"], "decide")

    async def test_invalid_verdict(self):
        self.verdict = "unknown"
        result = await self.stock_run(self.model)
        self.assertEqual(self.reads, [])
        self.assertEqual(result.finish_reason, "error")
        self.assertEqual(result.usage.total_tokens, 20)

    async def test_malformed_review(self):
        self.verdict = "malformed"
        result = await self.stock_run(self.model)
        self.assertEqual(result.finish_reason, "error")
        self.assertEqual(self.reads, [])
        self.assertIsNone(result.usage.cost)
        self.assertEqual(result.usage.calls[0]["usd"], "0.01")

    async def test_review_failure_and_partial_cost(self):
        self.verdict = None
        result = await self.stock_run(self.model)
        self.assertEqual(self.reads, [])
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(result.finish_reason, "error")
        self.assertEqual(result.error_code, "rate_limit")
        self.assertEqual(result.retry_after_ms, 250)
        self.assertIsNone(result.usage.total_tokens)
        self.assertEqual(result.usage.cost, 0.04)
        self.assertIsNone(result.text)

    async def litellm_run(self):
        from functools import partial

        with patch.dict(os.environ, LITELLM_LOCAL_MODEL_COST_MAP="True"):
            from litellm import acompletion

            model = chat(partial(acompletion, client=self.client, num_retries=0), model="openai/test")
            return await self.stock_run(model)

    @unittest.skipUnless(find_spec("litellm"), "install litellm to exercise the SDK")
    async def test_litellm_rate_limit(self):
        self.verdict = None
        result = await self.litellm_run()
        self.assertEqual(self.reads, [])
        self.assertEqual(result.error_code, "rate_limit")
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(len(result.usage.calls), 2)

    @unittest.skipUnless(find_spec("litellm"), "install litellm to exercise the SDK")
    async def test_litellm(self):
        result = await self.litellm_run()
        self.assertEqual(self.reads, ["red"])
        self.assertEqual(result.text, "12 bottles")
        self.assertEqual(result.usage.total_tokens, 30)
        self.assertEqual(result.usage.cost, 0.03)
