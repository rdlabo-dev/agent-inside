import asyncio
import json
from types import SimpleNamespace

import httpx2
from agent_inside import tool
from agent_inside.mcp import create_mcp_server
from mcp import Client, MCPError
from mcp.client.streamable_http import streamable_http_client
from tools import booking, calls, tables


@tool(enabled=True)
def invalid() -> int:
    return "private"


async def main(mode):
    calls.clear()
    context = SimpleNamespace(allowed=True)
    app = create_mcp_server(
        "venue",
        version="1",
        tools=[tables, booking, invalid],
        allowed_hosts=["demo.test"],
        context=lambda request: context,
    )
    async with (
        app.router.lifespan_context(app),
        httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http,
        Client(streamable_http_client("https://demo.test/mcp", http_client=http), mode=mode) as client,
    ):
        tools = {t.name: t for t in (await client.list_tools()).tools}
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
        try:
            await client.call_tool("booking", {})
        except MCPError as e:
            assert e.code == -32602
        else:
            raise AssertionError("Revoked read dispatched")
        assert {t.name for t in (await client.list_tools()).tools} == {"tables", "invalid"}
        denied = await http.post("https://demo.test/mcp", headers={"origin": "https://wrong.test"}, json={})
        assert denied.status_code == 403, denied


for mode in ("legacy", "2026-07-28"):
    asyncio.run(main(mode))
print("Python MCP passed")
