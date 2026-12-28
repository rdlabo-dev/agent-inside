"""Exercise the public factories using the official SDKs with local transports."""

import asyncio
import json
from typing import TypedDict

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
                assert body["contents"] == [{"parts": [{"text": "Four?"}], "role": "user"}]
                part = dict(text='{"tier":"reasoning","confidence":1}')
            candidate = dict(content=dict(role="model", parts=[part]), finishReason="STOP")
            return httpx2.Response(200, json=dict(candidates=[candidate], usageMetadata=dict(totalTokenCount=3)))
        assert path == "/custom/chat/completions" and body["model"] == "gpt-4.1"
        assert "parallel_tool_calls" not in body
        if "response_format" in body:
            fmt = body["response_format"]
            assert fmt["type"] == "json_schema"
            assert fmt["json_schema"]["schema"]["properties"]["total"]["type"] == "integer"
            assert body["messages"][-1]["content"][-1]["type"] == "image_url"
            message = dict(role="assistant", content='{"total":20000}')
            return httpx2.Response(200, json=dict(choices=[dict(message=message)], usage=dict(total_tokens=3)))
        assert body["tools"]
        if any(m["role"] == "tool" for m in body["messages"]):
            message = dict(role="assistant", content="20000")
        else:
            fn = dict(name="tables", arguments='{"guests":4}')
            message = dict(role="assistant", tool_calls=[dict(id="c", type="function", function=fn)])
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
        logger, turn = capture()
        tiers = {"routine": model, "reasoning": model, "advanced": model}
        for agent, classify in (
            (Agent(model, logger=logger, tools=[tables]), False),
            (Agent(tiers, logger=logger, router=flash, tools=[tables]), True),
        ):
            seen.clear()
            calls.clear()
            result = await agent.run("Four?")
            if classify:
                assert seen.pop(0).endswith(":generateContent")
            assert seen == ["/custom/chat/completions"] * 2 and calls == [4]
            assert result.output == "20000" and turn["totalTokens"] == (9 if classify else 6)
            assert result.usage.requests == (3 if classify else 2)
        calls.clear()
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
        assert result.output == {"total": 20000} and calls == [4] and turn["totalTokens"] == 6
        assert not client.is_closed()


async def parallel():
    """Each provider's parallel calls must all run, buffered or streamed, and return every result."""

    def respond(request):
        body = json.loads(request.content)
        stream = "stream" in request.url.path.lower() or bool(body.get("stream"))
        if "contents" in body:
            results = [p for row in body["contents"] for p in row["parts"] if p.get("text", "").startswith('{"call"')]
            parts = (
                [dict(text="Both checked.")]
                if results
                else [dict(functionCall=dict(name="tables", args={"guests": n})) for n in (4, 6)]
            )
            reply = dict(candidates=[dict(content=dict(role="model", parts=parts), finishReason="STOP")])
        else:
            results = [m for m in body["messages"] if m["role"] == "tool"]
            tool_calls = [
                dict(index=i, id=f"c{n}", type="function", function=dict(name="tables", arguments=f'{{"guests":{n}}}'))
                for i, n in enumerate((4, 6))
            ]
            message = (
                dict(role="assistant", content="Both checked.")
                if results
                else dict(role="assistant", tool_calls=tool_calls)
            )
            key = "delta" if stream else "message"
            reply = dict(
                id="r", object="chat.completion.chunk" if stream else "chat.completion", created=0, model="gpt-4.1"
            )
            reply["choices"] = [{"index": 0, key: message, "finish_reason": "stop" if results else "tool_calls"}]
        if results:
            assert len(results) == 2
        if stream:
            return httpx2.Response(
                200, content=f"data: {json.dumps(reply)}\n\n", headers={"Content-Type": "text/event-stream"}
            )
        return httpx2.Response(200, json=reply)

    http = httpx2.AsyncClient(transport=httpx2.MockTransport(respond))
    async with (
        AsyncOpenAI(api_key="local", http_client=http) as openai,
        genai.Client(api_key="local", http_options=dict(httpx_async_client=http)).aio as google,
    ):
        for model in (create_openai(openai)("gpt-4.1"), create_google(google)("gemini-2.5-flash")):
            agent = Agent(model, tools=[tables])
            for stream in (False, True):
                calls.clear()
                question = "Tables for four and six?"
                result = await (agent.stream(question).result if stream else agent.run(question))
                assert result.output == "Both checked." and calls == [4, 6] and result.usage.requests == 2


asyncio.run(main())
asyncio.run(parallel())
