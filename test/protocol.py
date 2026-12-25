import asyncio
import json
import logging
import secrets
from contextlib import AsyncExitStack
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
from mcp.server.extension import MethodBinding, ResourceBinding, ToolBinding
from mcp.server.mcpserver.resources import TextResource
from mcp.server.subscriptions import InMemorySubscriptionBus, ResourceUpdated, ToolsListChanged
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


async def check_subscription(app, bus, *, tools_only=False):
    # HTTP test clients buffer the entire response. Observe each ASGI frame as it arrives.
    method = "subscriptions/listen"
    request = cases["request"]
    headers = {**request["headers"], "Mcp-Method": method, "host": "demo.test"}
    del headers["Mcp-Name"]
    params = {"_meta": request["body"]["params"]["_meta"], "notifications": cases["subscriptions"]}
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
                    expected = {"toolsListChanged": True} if tools_only else cases["subscriptions"]
                    assert event["params"]["notifications"] == expected, event
                    await bus.publish(ResourceUpdated("menu://tomorrow"))
                    await bus.publish(ResourceUpdated("menu://today"))
                    if tools_only:
                        await bus.publish(ToolsListChanged())
                else:
                    if not tools_only:
                        assert event["params"]["uri"] == "menu://today"
                    queue.put_nowait({"type": "http.disconnect"})

    await asyncio.wait_for(app(scope, queue.get, send), 5)
    change = "notifications/tools/list_changed" if tools_only else "notifications/resources/updated"
    assert methods == ["notifications/subscriptions/acknowledged", change]


async def check_request_state():
    seen = []

    async def ask(ctx):
        state = ctx.params.get("requestState")
        seen.append(state)
        if state is None:
            return types.InputRequiredResult(request_state="step-1")
        return None

    def create(key=None, configure=None, name="demo"):
        return create_mcp_server(
            name,
            version="1",
            tools=[listing],
            tool_options={"listing": {"request_input": ask}},
            allowed_hosts=["demo.test"],
            configure=configure,
            request_state_key=key,
        )

    clients = {}

    async def exchange(app, state=None, **arguments):
        request = cases["request"]
        params = {**request["body"]["params"], "name": "listing", "arguments": arguments}
        if state is not None:
            params["requestState"] = state
        if app not in clients:
            await stack.enter_async_context(app.router.lifespan_context(app))
            clients[app] = await stack.enter_async_context(httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)))
        response = await clients[app].post(
            url, headers={**request["headers"], "Mcp-Name": "listing"}, json={**request["body"], "params": params}
        )
        return response.json()

    def configure(server):
        pass

    async with AsyncExitStack() as stack:
        for setup in (None, configure):
            first = create(configure=setup)
            state = (await exchange(first))["result"]["requestState"]
            assert state and state != "step-1"
            assert (await exchange(first, state))["result"]["structuredContent"] == cases["results"]["listing"]
            assert (await exchange(first, state + "x"))["error"]["code"] == -32602
            assert (await exchange(first, state, other=True))["error"]["code"] == -32602
            assert (await exchange(create(), state))["error"]["code"] == -32602
            assert seen == [None, "step-1"]
            seen.clear()
        key = secrets.token_bytes(32)
        state = (await exchange(create(key)))["result"]["requestState"]
        replica = create(key, configure)
        assert (await exchange(replica, state))["result"]["structuredContent"] == cases["results"]["listing"]
        other = create(key, name="other")
        assert (await exchange(other, state))["error"]["code"] == -32602
        assert seen == [None, "step-1"]


async def check_exchange():
    request = cases["request"]

    async def probe(http, caps, progress=False):
        meta = {**request["body"]["params"]["_meta"], "io.modelcontextprotocol/clientCapabilities": caps}
        if progress:
            meta["progressToken"] = 1
        body = {**request["body"], "params": {"name": "listing", "arguments": {}, "_meta": meta}}
        return await http.post(url, headers={**request["headers"], "Mcp-Name": "listing"}, json=body)

    async def ask(ctx):
        if prompt:
            return types.InputRequiredResult.model_validate({"inputRequests": {"choice": prompt}})
        await ctx.session.report_progress(1)
        return None

    for options in ({}, {"streaming": False}, {"streaming": True}):
        app = create_mcp_server(
            "demo",
            version="1",
            tools=[listing],
            tool_options={"listing": {"request_input": ask}},
            allowed_hosts=["demo.test"],
            **options,
        )
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http,
        ):
            if not options:
                for caps, prompt in cases["inputs"]:
                    missing = await probe(http, {})
                    assert missing.json()["error"]["code"] == -32021, missing.text
                    reply = await probe(http, caps)
                    assert reply.json()["result"]["inputRequests"]["choice"] == prompt, reply.text
            prompt = None
            plain = await probe(http, {})
            assert plain.json()["result"]["structuredContent"] == cases["results"]["listing"], plain.text
            response = await probe(http, {}, True)
            if options.get("streaming"):
                assert "text/event-stream" in response.headers["content-type"], response.text
                frames = [json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")]
                assert frames[0]["method"] == "notifications/progress"
                assert frames[-1]["result"]["structuredContent"] == cases["results"]["listing"]
            else:
                assert response.json()["result"]["structuredContent"] == cases["results"]["listing"]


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

    def configure(server):
        @server.resource("menu://today")
        def menu():
            return "tea"

        @server.resource("menu://{day}")
        def daily(day: str):
            return f"menu for {day}"

        @server.prompt(name="menu")
        def prompt():
            return "Choose a drink"

        @server.completion()
        async def complete(ref, argument, context):
            return types.Completion(values=["today"])

    requests = []

    def request_input(ctx):
        requests.append(ctx.request_id)
        if (ctx.params or {}).get("inputResponses", {}).get("location"):
            return None
        return types.InputRequiredResult(input_requests={"location": types.ListRootsRequest()})

    wrapped = []

    async def track(ctx, call_next):
        wrapped.append(ctx.method)
        return await call_next(ctx)

    async def status(ctx, params):
        return types.Result(meta={"demo.test/status": "open"})

    def special() -> str:
        return "coffee"

    class Collision(Extension):
        identifier = "demo.test/collision"

        def tools(self):
            return [ToolBinding(special, kwargs={"name": "listing"})]

    try:
        create_mcp_server("demo", version="1", tools=[listing], extensions=[Collision()], allowed_hosts=["demo.test"])
    except ValueError as exc:
        assert "Duplicate tool name" in str(exc)
    else:
        raise AssertionError("Extension shadowed an Agent Inside tool")

    intercepted = []

    class Menu(Extension):
        identifier = "demo.test/menu"

        def methods(self):
            return [MethodBinding("demo.test/menu/status", types.RequestParams, status)]

        def resources(self):
            return [ResourceBinding(TextResource(uri="menu://special", name="special", text="coffee"))]

        async def intercept_tool_call(self, params, ctx, call_next):
            intercepted.append(params.name)
            return await call_next(ctx)

        def middleware_layers(self):
            return [track]

    bus = InMemorySubscriptionBus()

    class Specials(Extension):
        identifier = "demo.test/specials"

        def tools(self):
            return [ToolBinding(special)]

    for extensions in ([], [Specials()]):
        minimal = create_mcp_server(
            "minimal",
            version="1",
            tools=[listing],
            allowed_hosts=["demo.test"],
            subscriptions=bus,
            extensions=extensions,
        )
        async with minimal.router.lifespan_context(minimal):
            await check_subscription(minimal, bus, tools_only=True)

    @tool(enabled=False)
    def restricted() -> str:
        """This must never run."""
        reads.append("restricted")
        return "private"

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
        extensions=[Menu(), Specials()],
        subscriptions=bus,
        cache_hints={"tools/list": CacheHint(ttl_ms=500)},
        instructions="Use listing for menu items.",
        configure=configure,
        description=info["description"],
        website_url=info["websiteUrl"],
        icons=[types.Icon.model_validate(icon) for icon in info["icons"]],
        tools=[listing, optional, region, restricted],
        allowed_hosts=["demo.test"],
        context=context,
        logger=logger,
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        for name in ("legacyList", "extensionRequest"):
            req = cases[name]
            response = await http.post(url, headers=req["headers"], json=req["body"])
            result = response.json()["result"]
            if name == "legacyList":
                assert "ttlMs" not in result and "cacheScope" not in result
            else:
                assert result["_meta"]["demo.test/status"] == "open"
                assert req["body"]["method"] in wrapped
        await check_subscription(app, bus)
        for mode in ("legacy", "auto", version):
            async with Client(streamable_http_client(url, http_client=http), mode=mode) as client:
                listing_result = await client.list_tools()
                if mode == "legacy":
                    caps = client.server_capabilities
                    assert not (
                        caps.tools.list_changed
                        or caps.resources.list_changed
                        or caps.resources.subscribe
                        or caps.prompts.list_changed
                    )
                    reply = await client.call_tool("region", {"name": "East"})
                    assert reply.is_error and reply.content[0].text == cases["legacyInputError"], reply
                    assert not reads
                    requests.clear()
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
                assert any(r.name == "menu" for r in (await client.list_resources()).resources)
                assert (await client.read_resource("menu://special")).contents[0].text == "coffee"
                assert (await client.list_prompts()).prompts[0].name == "menu"
                assert (await client.read_resource("menu://today")).contents[0].text == "tea"
                assert (await client.get_prompt("menu")).messages[0].content.text == "Choose a drink"
                assert (await client.read_resource("menu://friday")).contents[0].text == "menu for friday"
                assert any(t.name == "special" for t in listing_result.tools)
                intercepted.clear()
                assert (await client.call_tool("special", {})).content[0].text == "coffee"
                assert intercepted == ["special"]
                template = (await client.list_resource_templates()).resource_templates[0].uri_template
                ref = types.ResourceTemplateReference(uri=template)
                suggestions = await client.complete(ref, {"name": "day", "value": "to"})
                assert suggestions.completion.values == ["today"]
                for name, value in cases["results"].items():
                    reply = await client.call_tool(name, {})
                    assert intercepted[-1] == name and intercepted.count(name) == 1
                    if name == "listing":
                        assert reply.content[0].type == "resource_link"
                    assert [(e["event"], e["tool"]) for e in logs] == [("read", name)]
                    logs.clear()
                    assert "structured_content" in reply.model_fields_set
                    assert reply.structured_content == ({"result": value} if mode == "legacy" else value)
        body = cases["request"]["body"]
        headers = {**cases["request"]["headers"], "Mcp-Param-Region": "East"}
        assert all(t.name != "restricted" for t in listing_result.tools)
        denied = await http.post(
            url,
            headers={**cases["request"]["headers"], "Mcp-Name": "restricted"},
            json={**body, "params": {**body["params"], "name": "restricted", "arguments": {}}},
        )
        assert denied.json()["error"]["code"] == -32602 and not reads, denied.text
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


asyncio.run(check_request_state())
asyncio.run(check_exchange())
asyncio.run(mcp())
asyncio.run(chat())
