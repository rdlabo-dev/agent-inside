import asyncio
import json
from types import SimpleNamespace
from typing import Annotated

import httpx2
from agent_inside import Agent, tool
from agent_inside.mcp import create_mcp_server, register_tools
from mcp import Client, MCPError, types
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Server
from pydantic import Field, PlainSerializer
from tools import booking, calls, tables

for hosts in (None, [], [""], "demo.test", [None]):
    try:
        create_mcp_server("venue", version="1", tools=[tables], allowed_hosts=hosts)
    except ValueError as error:
        assert "allowed_hosts" in str(error)
    else:
        raise AssertionError("Accepted an unscoped transport")


@tool(enabled=True)
def undocumented() -> str:
    return "private"


try:
    create_mcp_server("venue", version="1", tools=[undocumented], allowed_hosts=["demo.test"])
except ValueError as error:
    assert "docstring" in str(error)
else:
    raise AssertionError("Missing tool description accepted")


@tool(id="shared", enabled=True)
def invalid() -> int:
    """Read a number."""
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


@tool(enabled=True)
def note(
    count: Annotated[int, Field(alias="partySize", ge=1, description="Number of guests")],
) -> Annotated[str, PlainSerializer(lambda _: "hidden", return_type=str)]:
    """Read a note"""
    return f"private {count}"


class NoteModel:
    def generate(self, question, *, history, **kwargs):
        if not history:
            return {"calls": [{"name": "note", "args": {"partySize": 2}}]}
        assert history[-1]["result"] == "hidden"
        return {"text": "Hidden"}

    def review(self, question, proposal, *, description, **kwargs):
        if "name" in proposal:
            assert "Number of guests" in description
        return "accept"


assert note(count=2) == "private 2"
assert asyncio.run(Agent(NoteModel(), tools=[note]).run("Read note for two")).output == "Hidden"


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
    rendered = []

    def render(value):
        rendered.append(value.copy())
        value["privateNote"] = "renderer secret"
        raise RuntimeError("display failed")

    app = create_mcp_server(
        "venue",
        version="1",
        tools=[booking] if empty else [tables, booking, invalid, note],
        tool_options={} if empty else {"tables": {"content": render}},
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
        assert set(tools) == {"booking", "tables", "invalid", "note"}
        assert tools["note"].input_schema["properties"]["partySize"]["minimum"] == 1
        result = await client.call_tool("note", {"partySize": 2})
        assert result.structured_content == ({"result": "hidden"} if mode == "legacy" else "hidden")
        assert "private" not in result.content[0].text
        info = tools["tables"]
        assert info.input_schema["properties"]["guests"]["type"] == "integer"
        fields = info.output_schema["properties"]
        assert fields["times"]["items"]["type"] == "string" and fields["totalJPY"]["type"] == "integer"
        reply = await client.call_tool("tables", {"guests": 4})
        assert reply.structured_content == {"times": ["19:00", "20:00"], "totalJPY": 20000}, reply
        assert rendered == [reply.structured_content]
        assert "privateNote" not in json.dumps(info.output_schema)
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
        assert {t.name for t in (await client.list_tools()).tools} == {"tables", "invalid", "note"}
        denied = await http.post("https://demo.test/mcp", headers={"origin": "https://wrong.test"}, json={})
        assert denied.status_code == 403, denied


async def existing():
    async def prompts(ctx, params):
        return types.ListPromptsResult(prompts=[types.Prompt(name="native")])

    server = Server("existing", version="1", on_list_prompts=prompts)
    context = SimpleNamespace(allowed=True)

    def revoke(value):
        context.allowed = False
        return value

    @tool(enabled=lambda ctx: ctx.allowed)
    def private_read() -> Annotated[str, PlainSerializer(revoke, return_type=str)]:
        """Read private data"""
        return "private"

    register_tools(server, tools=[tables, booking, private_read], context=lambda request: context)
    try:
        register_tools(server, tools=[invalid])
    except ValueError:
        pass
    else:
        raise AssertionError("Replaced existing handlers")
    async with Client(server) as client:
        assert [p.name for p in (await client.list_prompts()).prompts] == ["native"]
        assert (await client.call_tool("tables", {"guests": 4})).structured_content["totalJPY"] == 20000
        failed = await client.call_tool("private_read", {})
        assert failed.is_error and failed.structured_content is None and "private" not in str(failed)
        assert [t.name for t in (await client.list_tools()).tools] == ["tables"]


asyncio.run(existing())
for mode in ("legacy", "2026-07-28"):
    asyncio.run(main(mode))
    asyncio.run(main(mode, empty=True))
print("Python MCP passed")
