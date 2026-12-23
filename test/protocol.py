import asyncio
import json
import logging
from functools import partial
from pathlib import Path
from typing import Annotated, TypedDict

import httpx2
from agent_inside import Agent, tool
from agent_inside.mcp import create_mcp_server, register_tools
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Server
from pydantic import Field

cases = json.loads(Path(__file__).with_suffix(".json").read_text())
url = "https://demo.test/mcp"
version = cases["request"]["headers"]["MCP-Protocol-Version"]
reads = []


class Item(TypedDict):
    name: str


@tool(enabled=True)
def listing() -> list[Item]:
    """List the available items."""
    return [{"name": "tea"}]


@tool(enabled=True)
def optional() -> str | None:
    """Find the optional value."""
    return None


@tool(enabled=True)
def region(name: Annotated[str, Field(json_schema_extra={"x-mcp-header": "Region"})]) -> str:
    """Return the selected region."""
    reads.append(name)
    return name


async def mcp():
    # A host lookup takes precedence over the registered tool schemas in MCP 2.4.
    server = Server("venue", version="1", get_tool_input_schema=lambda name: {})
    try:
        register_tools(server, tools=[region])
    except ValueError as error:
        assert "get_tool_input_schema" in str(error)
    else:
        raise AssertionError("Host lookup bypassed parameter header validation")
    register_tools(server, tools=[listing])

    contexts = []
    fail = False

    def context(request):
        contexts.append(request)
        if fail and len(contexts) == 1:
            raise ValueError("Context unavailable")

    logs = []

    class Capture(logging.Handler):
        def emit(self, record):
            logs.append(record.agent_inside)

    logger = logging.Logger("mcp", logging.DEBUG)
    logger.addHandler(Capture())
    app = create_mcp_server(
        "venue",
        version="1",
        tools=[listing, optional, region],
        allowed_hosts=["demo.test"],
        context=context,
        logger=logger,
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        for mode in ("legacy", version):
            async with Client(streamable_http_client(url, http_client=http), mode=mode) as client:
                await client.list_tools()
                for name, value in cases["results"].items():
                    reply = await client.call_tool(name, {})
                    assert [(e["event"], e["tool"]) for e in logs] == [("read", name)]
                    logs.clear()
                    assert "structured_content" in reply.model_fields_set
                    assert reply.structured_content == ({"result": value} if mode == "legacy" else value)
        for header, status in cases["headers"]:
            headers = cases["request"]["headers"].copy()
            if header:
                headers["Mcp-Param-Region"] = header
            contexts.clear()
            response = await http.post(url, headers=headers, json=cases["request"]["body"])
            assert len(contexts) == 1
            assert response.status_code == status, response.text
            if status == 400:
                assert response.json()["error"]["code"] == -32020
            assert reads == (["East"] if status == 200 else [])

        # An internal schema lookup failure must not become an unchecked call.
        fail = True
        contexts.clear()
        response = await http.post(url, headers=cases["request"]["headers"], json=cases["request"]["body"])
        assert "error" in response.json()
        assert len(contexts) == 1 and reads == ["East"]


async def chat():
    class Model:
        questions = []

        def generate(self, question, **kwargs):
            self.questions.append(question)
            return {"text": "ok"}

    model = Model()
    async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=Agent(model).handle)) as http:
        for method, media, accept, status, mime in cases["http"]:
            headers = {}
            if media:
                headers["content-type"] = media
            if accept is not None:
                headers["accept"] = accept
            before = len(model.questions)
            response = await http.request(method, "https://demo.test/chat", headers=headers, json={"question": "hi"})
            assert response.status_code == status, accept
            if status == 405:
                assert response.headers["allow"] == "POST"
            if mime:
                assert response.headers["content-type"].split(";")[0] == mime
            assert len(model.questions) - before == int(status == 200)

    effects = []

    def unexpected(*args, **kwargs):
        effects.append("unexpected dispatch")

    @tool(enabled=True)
    def lookup() -> str:
        """Look up a value."""
        effects.append("tool")
        return "unused"

    async def chunks(data):
        yield data[:8]
        yield data[8:]

    agent = Agent(model)
    guarded = Agent(model, tools=[lookup])
    for case in cases["bodies"]:
        body = case["body"]
        if "repeat" in case:
            body = {"question": body["question"] * case["repeat"]}
        raw = body if isinstance(body, str) else json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        data = raw.ljust(case.get("size", 0)).encode(case.get("encoding", "utf8").replace("utf16le", "utf-16-le"))
        invalid = case["status"] in (400, 413)
        headers = {"content-type": "application/json", "accept": "text/event-stream" if invalid else "application/json"}
        target = partial(guarded.handle, storage=unexpected) if invalid else agent.handle
        before = len(model.questions)
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=target)) as http:
            response = await http.post("https://demo.test/chat", headers=headers, content=chunks(data))
        assert response.status_code == case["status"], case
        expected = [case["question"]] if "question" in case else []
        assert model.questions[before:] == expected, (case, model.questions[before:])
        assert not effects


asyncio.run(mcp())
asyncio.run(chat())
