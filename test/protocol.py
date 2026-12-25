import asyncio
import json
import logging
from functools import partial
from pathlib import Path
from typing import Annotated, TypedDict

import httpx2
from agent_inside import Agent, tool
from agent_inside.mcp import create_mcp_server, register_tools
from mcp import Client, types
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Extension, Server
from mcp.server.caching import CacheHint
from mcp.server.subscriptions import InMemorySubscriptionBus, ToolsListChanged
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


async def check_subscription(app, bus):
    # HTTP test clients buffer the entire response. Observe each ASGI frame as it arrives.
    method = "subscriptions/listen"
    request = cases["request"]
    headers = {**request["headers"], "Mcp-Method": method, "host": "demo.test"}
    del headers["Mcp-Name"]
    params = {"_meta": request["body"]["params"]["_meta"], "notifications": {"toolsListChanged": True}}
    body = json.dumps({"jsonrpc": "2.0", "id": 7, "method": method, "params": params}).encode()
    scope = {
        "type": "http",
        "method": "POST",
        "scheme": "https",
        "path": "/mcp",
        "query_string": b"",
        "http_version": "1.1",
        "server": ("demo.test", 443),
        "client": ("127.0.0.1", 8000),
        "headers": [(key.lower().encode(), value.encode()) for key, value in headers.items()],
    }
    queue = asyncio.Queue()
    queue.put_nowait({"type": "http.request", "body": body})
    methods = []

    async def send(frame):
        for line in frame.get("body", b"").splitlines():
            if line.startswith(b"data:"):
                event = json.loads(line[5:])
                methods.append(event["method"])
                assert event["params"]["_meta"]["io.modelcontextprotocol/subscriptionId"] == 7
                if len(methods) == 1:
                    await bus.publish(ToolsListChanged())
                else:
                    queue.put_nowait({"type": "http.disconnect"})

    await asyncio.wait_for(app(scope, queue.get, send), 5)
    assert methods == ["notifications/subscriptions/acknowledged", "notifications/tools/list_changed"]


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

    async def resources(ctx, params):
        return types.ListResourcesResult(resources=[types.Resource(name="menu", uri="menu://today")])

    async def prompts(ctx, params):
        return types.ListPromptsResult(prompts=[types.Prompt(name="menu")])

    async def templates(ctx, params):
        template = types.ResourceTemplate(name="daily", uri_template="menu://{day}")
        return types.ListResourceTemplatesResult(resource_templates=[template])

    async def read(ctx, params):
        return types.ReadResourceResult(contents=[types.TextResourceContents(uri=params.uri, text="tea")])

    async def prompt(ctx, params):
        return types.GetPromptResult(messages=[])

    async def complete(ctx, params):
        return types.CompleteResult(completion=types.Completion(values=["today"]))

    def configure(server):
        server.add_request_handler("resources/templates/list", types.PaginatedRequestParams, templates)
        server.add_request_handler("resources/read", types.ReadResourceRequestParams, read)
        server.add_request_handler("prompts/get", types.GetPromptRequestParams, prompt)
        server.add_request_handler("completion/complete", types.CompleteRequestParams, complete)
        server.add_request_handler("resources/list", types.PaginatedRequestParams, resources)
        server.add_request_handler("prompts/list", types.PaginatedRequestParams, prompts)

    requests = []

    def request_input(ctx):
        requests.append(ctx.request_id)
        if (ctx.params or {}).get("inputResponses", {}).get("location"):
            return None
        return types.InputRequiredResult(input_requests={"location": types.ListRootsRequest()})

    class Menu(Extension):
        identifier = "demo.test/menu"

    bus = InMemorySubscriptionBus()
    info = cases["serverInfo"]
    app = create_mcp_server(
        info["name"],
        version=info["version"],
        title=info["title"],
        tool_options={
            "region": {"request_input": request_input},
            "listing": {
                **cases["toolMetadata"],
                "content": lambda result: [types.ResourceLink(type="resource_link", name="menu", uri="menu://today")],
            },
        },
        extensions=[Menu()],
        subscriptions=bus,
        cache_hints={"tools/list": CacheHint(ttl_ms=500)},
        instructions="Use listing for menu items.",
        configure=configure,
        description=info["description"],
        website_url=info["websiteUrl"],
        icons=[types.Icon.model_validate(icon) for icon in info["icons"]],
        tools=[listing, optional, region],
        allowed_hosts=["demo.test"],
        context=context,
        logger=logger,
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        await check_subscription(app, bus)
        for mode in ("legacy", "auto", version):
            async with Client(streamable_http_client(url, http_client=http), mode=mode) as client:
                listing_result = await client.list_tools()
                if mode == "legacy":
                    assert client.server_info.model_dump(by_alias=True, exclude_none=True) == info
                else:
                    assert (
                        listing_result.model_dump(by_alias=True)["_meta"]["io.modelcontextprotocol/serverInfo"] == info
                    )
                if mode != "legacy":
                    assert listing_result.ttl_ms == 500
                if mode == "auto":
                    assert client.server_capabilities.extensions["demo.test/menu"] == {}
                    assert client.instructions == "Use listing for menu items."
                item = next(t for t in listing_result.tools if t.name == "listing")
                fields = item.model_dump(by_alias=True, exclude_none=True, mode="json")
                for key, expected in cases["toolMetadata"].items():
                    assert fields[key] == ({**expected, "readOnlyHint": True} if key == "annotations" else expected)
                assert (await client.list_resources()).resources[0].name == "menu"
                assert (await client.list_prompts()).prompts[0].name == "menu"
                assert (await client.read_resource("menu://today")).contents[0].text == "tea"
                assert (await client.get_prompt("menu")).messages == []
                template = (await client.list_resource_templates()).resource_templates[0].uri_template
                ref = types.ResourceTemplateReference(uri=template)
                suggestions = await client.complete(ref, {"name": "day", "value": "to"})
                assert suggestions.completion.values == ["today"]
                for name, value in cases["results"].items():
                    reply = await client.call_tool(name, {})
                    if name == "listing":
                        assert reply.content[0].type == "resource_link"
                    assert [(e["event"], e["tool"]) for e in logs] == [("read", name)]
                    logs.clear()
                    assert "structured_content" in reply.model_fields_set
                    assert reply.structured_content == ({"result": value} if mode == "legacy" else value)
        body = cases["request"]["body"]
        headers = {**cases["request"]["headers"], "Mcp-Param-Region": "East"}
        invalid = {**body, "params": {**body["params"], "arguments": {"name": "East", "extra": True}}}
        rejected = await http.post(url, headers=headers, json=invalid)
        assert rejected.json()["result"]["isError"] and not requests and not reads, rejected.text
        meta = {**body["params"]["_meta"], "io.modelcontextprotocol/clientCapabilities": {}}
        unsupported = {**body, "params": {**body["params"], "_meta": meta}}
        missing = await http.post(url, headers=headers, json=unsupported)
        assert missing.json()["error"]["code"] == -32021, missing.text
        pending = await http.post(url, headers=headers, json=body)
        assert pending.json()["result"]["resultType"] == "input_required", pending.text
        assert not reads
        retry = {**body, "params": {**body["params"], "inputResponses": {"location": {"roots": []}}}}
        for header, status in cases["headers"]:
            headers = cases["request"]["headers"].copy()
            if header:
                headers["Mcp-Param-Region"] = header
            contexts.clear()
            response = await http.post(url, headers=headers, json=retry)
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
