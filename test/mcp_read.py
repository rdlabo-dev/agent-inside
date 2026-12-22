import asyncio
import json
from types import SimpleNamespace

import httpx2
from agent_inside import tool
from agent_inside.mcp import create_mcp_server, register_tools
from mcp import Client, MCPError, types
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Server
from tools import booking, calls, tables


@tool(id="shared", enabled=True)
def invalid() -> int:
    return "private"


@tool(id="shared", enabled=True)
def another() -> int:
    return 1


try:
    create_mcp_server("venue", version="1", tools=[another, invalid], allowed_hosts=["demo.test"])
except ValueError as error:
    assert "Duplicate tool id" in str(error)
else:
    raise AssertionError("Duplicate IDs registered")


async def assert_hidden(client):
    try:
        await client.call_tool("booking", {})
    except MCPError as e:
        assert e.code == -32602
    else:
        raise AssertionError("Denied read dispatched")


async def main(mode, *, empty=False):
    calls.clear()
    context = SimpleNamespace(allowed=not empty)
    app = create_mcp_server(
        "venue",
        version="1",
        tools=[booking] if empty else [tables, booking, invalid],
        allowed_hosts=["demo.test"],
        context=lambda request: context,
    )
    async with (
        app.router.lifespan_context(app),
        httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http,
        Client(streamable_http_client("https://demo.test/mcp", http_client=http), mode=mode) as client,
    ):
        tools = {t.name: t for t in (await client.list_tools()).tools}
        if empty:
            assert not tools
            await assert_hidden(client)
            return
        assert set(tools) == {"booking", "tables", "invalid"}
        info = tools["tables"]
        assert info.input_schema["properties"]["guests"]["type"] == "integer"
        fields = info.output_schema["properties"]
        assert fields["times"]["items"]["type"] == "string" and fields["totalJPY"]["type"] == "integer"
        reply = await client.call_tool("tables", {"guests": 4})
        assert reply.structured_content == {"times": ["19:00", "20:00"], "totalJPY": 20000}, reply
        assert json.loads(reply.content[0].text) == reply.structured_content
        assert (await client.call_tool("tables", {"guests": "4"})).is_error
        assert calls == [4]
        assert (await client.call_tool("booking", {})).structured_content == (
            {"result": ["19:00"]} if mode == "legacy" else ["19:00"]
        )
        failed = await client.call_tool("invalid", {})
        assert failed.is_error and failed.structured_content is None and "private" not in str(failed)
        context.allowed = False
        await assert_hidden(client)
        assert {t.name for t in (await client.list_tools()).tools} == {"tables", "invalid"}
        denied = await http.post("https://demo.test/mcp", headers={"origin": "https://wrong.test"}, json={})
        assert denied.status_code == 403, denied


async def existing():
    async def prompts(ctx, params):
        return types.ListPromptsResult(prompts=[types.Prompt(name="native")])

    server = Server("existing", version="1", on_list_prompts=prompts)
    context = SimpleNamespace(allowed=True)
    register_tools(server, tools=[tables, booking], context=lambda request: context)
    try:
        register_tools(server, tools=[invalid])
    except ValueError:
        pass
    else:
        raise AssertionError("Replaced existing handlers")
    async with Client(server) as client:
        assert [p.name for p in (await client.list_prompts()).prompts] == ["native"]
        assert (await client.call_tool("tables", {"guests": 4})).structured_content["totalJPY"] == 20000
        context.allowed = False
        assert [t.name for t in (await client.list_tools()).tools] == ["tables"]


asyncio.run(existing())
for mode in ("legacy", "2026-07-28"):
    asyncio.run(main(mode))
    asyncio.run(main(mode, empty=True))
print("Python MCP passed")
