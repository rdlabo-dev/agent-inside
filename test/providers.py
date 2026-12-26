"""Exercise the public factories using the official SDKs with local transports."""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace as Item
from typing import TypedDict
from unittest import TestCase

import httpx2
from agent_inside import Agent
from agent_inside.providers import create_google, create_openai
from google import genai
from openai import AsyncOpenAI
from tools import calls, tables
from turn import capture


class Price(TypedDict):
    total: int


async def main():
    seen = []
    expected_files = []

    def respond(request):
        body = json.loads(request.content)
        path = request.url.path
        seen.append(path)
        assert request.headers["x-app"] == "demo"
        if path.endswith("/decisions"):
            assert body["model"] == "gemini-decision-2" and "tables" in body["input"]
            assert set(body["questions"]["review"]["criteria"]) == {"accept", "arguments", "intent"}
            answer = dict(type="choice", choice="accept", confidence=1, probabilities={"accept": 1})
            return httpx2.Response(200, json=dict(answers={"review": answer}, usage=dict(total_tokens=3), **flags))
        if path.endswith(":generateContent"):
            assert [
                part["inlineData"]["mime_type"]
                for row in body["contents"]
                for part in row["parts"]
                if "inlineData" in part
            ] == expected_files
            if expected_files:
                assert body["contents"][-1]["parts"][-1]["inlineData"]["display_name"] == "menu.pdf"
            if "tools" in body:
                fn = body["tools"][0]["functionDeclarations"][0]
                assert fn["name"] == "tables" and "totalJPY" in fn["description"]
                config = body["generationConfig"]
                assert config["responseMimeType"] == "application/json"
                assert config["responseJsonSchema"]["properties"]["total"]["type"] == "integer"
                part = (
                    dict(text='{"total":20000}')
                    if "20000" in str(body)
                    else dict(functionCall=dict(name="tables", args={"guests": 4}))
                )
            else:
                assert "tables" in str(body) and "guests" in str(body)
                part = dict(text="accept")
            candidate = dict(content=dict(role="model", parts=[part]), finishReason="STOP")
            return httpx2.Response(200, json=dict(candidates=[candidate], usageMetadata=dict(totalTokenCount=3)))
        assert path == "/custom/chat/completions" and body["model"] == "gpt-4.1"
        assert body.get("parallel_tool_calls") is (False if body.get("tools") else None)
        if "response_format" in body:
            fmt = body["response_format"]
            assert fmt["type"] == "json_schema"
            assert fmt["json_schema"]["schema"]["properties"]["total"]["type"] == "integer"
            assert body["messages"][-1]["content"][-1]["type"] == "image_url"
            message = dict(role="assistant", content='{"total":20000}')
            return httpx2.Response(200, json=dict(choices=[dict(message=message)], usage=dict(total_tokens=3)))
        message = dict(role="assistant", content="accept")
        if body.get("tools"):
            if any(m["role"] == "tool" for m in body["messages"]):
                message["content"] = "20000"
            else:
                fn = dict(name="tables", arguments='{"guests":4}')
                message["tool_calls"] = [dict(id="c", type="function", function=fn)]
        return httpx2.Response(200, json=dict(choices=[dict(message=message)], usage=dict(total_tokens=3)))

    headers = {"x-app": "demo"}
    http = httpx2.AsyncClient(transport=httpx2.MockTransport(respond))
    opts = dict(
        headers=headers,
        client_args=dict(trust_env=False),
        async_client_args=dict(trust_env=False, transport=httpx2.MockTransport(respond)),
    )
    async with (
        AsyncOpenAI(
            api_key="local", base_url="https://demo.invalid/custom", default_headers=headers, http_client=http
        ) as client,
        genai.Client(api_key="local", http_options=opts).aio as gemini,
    ):
        openai = create_openai(client)
        google = create_google(gemini)
        model = openai("gpt-4.1")
        answer = await Agent(model=model).run(
            "Price?", files=[{"media_type": "image/png", "data": b"photo"}], output=Price
        )
        assert answer.output == {"total": 20000}
        flash = google("gemini-2.5-flash")
        judge = google.decision_model("gemini-decision-2")
        flags = {}
        logger, turn = capture()
        for reviewer, route in [(None, "/chat/completions"), (flash, ":generateContent"), (judge, "/decisions")]:
            seen.clear()
            calls.clear()
            result = await Agent(model=model, logger=logger, reviewer=reviewer, tools=[tables]).run("Four?")
            assert len(seen) == 3 and seen[1].endswith(route) and calls == [4]
            assert result.output == "20000" and turn["totalTokens"] == 9
        calls.clear()
        for flags in [{"truncated": True}, {"prompt_feedback": {"block_reason": "safety"}}]:
            with TestCase().assertRaises(RuntimeError):
                await Agent(model=model, reviewer=judge, tools=[tables]).run("Four?")
            assert not calls
        expected_files = ["image/png", "audio/wav", "application/pdf"]
        result = await Agent(model=flash, logger=logger, tools=[tables]).run(
            "Four?",
            files=[
                {"media_type": "image/png", "data": b"photo"},
                {"media_type": "audio/wav", "data": b"a"},
                {"media_type": "application/pdf", "data": b"b", "filename": "menu.pdf"},
            ],
            output=Price,
        )
        assert result.output == {"total": 20000} and calls == [4] and turn["totalTokens"] == 9
        assert not client.is_closed()


async def decisions():
    def generate(question, *, history, **kwargs):
        return ({"text": "20000"} if history else {"calls": [{"name": "tables", "args": {"guests": 4}}]}), 3

    def respond(request):
        assert request.url.path == "/v1/decisions"
        body = json.loads(request.content)
        assert body["model"] == "test" and "tables" in body["input"]
        assert sorted(c["value"] for c in body["questions"][0]["choices"]) == ["accept", "arguments", "intent"]
        answers = [
            dict(
                name="review",
                type="choice",
                choice=c,
                probabilities=[dict(value=c, probability=1)],
            )
            if c
            else dict(name="review", type="refusal")
            for c in case["choices"]
        ]
        if "confidence" in case:
            answers[0]["confidence"] = case["confidence"]
        return httpx2.Response(
            200,
            json=dict(
                model="test",
                answers=answers,
                truncated=case.get("truncated", False),
                usage=dict(input_tokens=2, output_tokens=1, total_tokens=3),
            ),
        )

    cases = json.loads(Path(__file__).with_name("decisions.json").read_text())
    cases.append({"choices": ["accept"], "confidence": 2, "finish": "error"})
    for base in ("https://api.openai.com/v1", "https://ai-gateway.vercel.sh/v1"):
        http = httpx2.AsyncClient(transport=httpx2.MockTransport(respond))
        async with AsyncOpenAI(api_key="local", base_url=base, http_client=http) as client:
            reviewer = create_openai(client).decision_model("test")
            logger, turn = capture()
            agent = Agent(Item(generate=generate), logger=logger, reviewer=reviewer, tools=[tables])
            for case in cases:
                calls.clear()
                if case["finish"] == "completed":
                    result = await agent.run("A table for four?")
                    assert result.status == "completed"
                else:
                    with TestCase().assertRaises(RuntimeError):
                        await agent.run("A table for four?")
                assert turn["finishReason"] == case["finish"]
                assert calls == ([4] if case["finish"] == "completed" else [])
                if calls:
                    assert turn["totalTokens"] == 9
                    assert result.usage.total_tokens == 9 and result.usage.requests == 3

            blocked = Agent(Item(), reviewer=reviewer, tools=[tables])
            with TestCase().assertRaises(RuntimeError):
                await blocked.run("Seats?", files=[{"media_type": "image/png", "data": b"x"}])


asyncio.run(main())
asyncio.run(decisions())
