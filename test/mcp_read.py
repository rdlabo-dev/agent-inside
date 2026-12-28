import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace
from typing import Annotated
from unittest.mock import AsyncMock

import httpx2
from agent_inside import Agent, memory_storage, tool
from agent_inside._validation import input_schema
from agent_inside.mcp import create_mcp_server, register_tools
from agent_inside.providers import chat
from jsonschema import Draft202012Validator
from jsonschema.validators import validator_for
from mcp import Client, MCPError, types
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Server
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer
from tools import booking, calls, tables


def same_validation(before, after, examples):
    for schema in (before, after):
        validator = validator_for(schema, default=Draft202012Validator)(schema)
        assert [validator.is_valid(value) for value, _ in examples] == [valid for _, valid in examples], schema


async def compact_schemas():
    class Open(BaseModel):
        model_config = ConfigDict(extra="forbid")
        status: str

    class Details(BaseModel):
        reference: str

    def label_receipt(schema):
        receipt = schema["properties"]["receipt"]
        receipt["title"] = "Payment " + receipt["title"]

    class Paid(Open):
        model_config = ConfigDict(json_schema_mode_override="validation", json_schema_extra=label_receipt)
        receipt: str
        details: Details | None = None

    @tool()
    def find(payment: Open | Paid, note: Annotated[str, Field(title="Visible note")]) -> Open | Paid:
        """Find"""
        return payment

    reply = SimpleNamespace(tool_calls=[], content="OK")
    create = AsyncMock(return_value=SimpleNamespace(choices=[SimpleNamespace(message=reply)]))
    agent = Agent(chat(create, model="local"), tools=[find])
    await agent.run("Find a payment", storage=memory_storage())
    sent = create.call_args.kwargs["tools"][0]["function"]
    parameters = input_schema(find.inputs)
    output = find.outputs.json_schema(mode="serialization")
    described = json.loads(sent["description"].removeprefix("Find\nOutput: "))

    assert sent["parameters"]["properties"]["note"]["title"] == "Visible note"
    assert "title" not in sent["parameters"] and "title" not in sent["parameters"]["$defs"]["Paid"]
    for schema in (described, sent["parameters"]):
        assert schema["$defs"]["Paid"]["properties"]["receipt"]["title"] == "Payment Receipt"
        assert schema["$defs"]["Paid"]["additionalProperties"] is False
    assert "additionalProperties" not in described["$defs"]["Details"]
    assert sent["parameters"]["$defs"]["Details"]["additionalProperties"] is False
    paid = {"status": "paid", "receipt": "r1"}
    examples = [({"status": "open"}, True), (paid, True), ({**paid, "other": 1}, False), ({}, False)]
    same_validation(output, described, examples)
    same_validation(
        parameters,
        sent["parameters"],
        [({"payment": value, "note": "n"}, valid) for value, valid in examples],
    )


asyncio.run(compact_schemas())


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
        assert kwargs["tools"]["note"]["inputSchema"]["properties"]["partySize"]["description"] == "Number of guests"
        if not history:
            return {"calls": [{"name": "note", "args": {"partySize": 2}}]}
        assert history[-1]["result"] == "hidden"
        return {"text": "Hidden"}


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


async def cached_output_schemas():
    generated = []

    class ObserveSchema:
        def __get_pydantic_json_schema__(self, schema, handler):
            if handler.mode == "serialization":
                generated.append(handler.mode)
            return handler(schema)

    class Seat(BaseModel):
        number: int

    @tool(enabled=True)
    def seats() -> Annotated[list[Seat], ObserveSchema()]:
        """Read seats"""
        return [Seat(number=1)]

    server = register_tools(Server("cached", version="1"), tools=[seats])
    listing = server.get_request_handler("tools/list").handler
    assert not generated

    async def output_schema(version):
        ctx = SimpleNamespace(protocol_version=version, request=None)
        return (await listing(ctx, None)).tools[0].output_schema

    for version in ("2025-11-25", "2026-07-28"):
        schema = await output_schema(version)
        expected = deepcopy(schema)
        assert "$defs" in schema and ("result" in schema.get("properties", {})) == (version == "2025-11-25")
        schema["$defs"]["Seat"]["properties"]["number"]["type"] = "string"
        schema.clear()
        assert await output_schema(version) == expected
    for mode in ("legacy", "2026-07-28"):
        async with Client(server, mode=mode) as client:
            await client.list_tools()
            for _ in range(2):
                reply = await client.call_tool("seats", {})
                value = [{"number": 1}]
                assert reply.structured_content == ({"result": value} if mode == "legacy" else value), reply
    assert generated == ["serialization"]


async def compact_results(mode):
    @tool(enabled=True)
    def menu(empty: bool) -> list[str]:
        """Read the menu."""
        return [] if empty else ["親子丼", '「寿司」\n"特上" 🍣']

    @tool(enabled=True)
    def temperature() -> float:
        """Read the temperature."""
        return float("nan")

    server = Server("menu", version="1")
    register_tools(server, tools=[menu, temperature])
    async with Client(server, mode=mode) as client:
        for empty, items, text in (
            (False, ["親子丼", '「寿司」\n"特上" 🍣'], r'["親子丼","「寿司」\n\"特上\" 🍣"]'),
            (True, [], "[]"),
        ):
            reply = await client.call_tool("menu", {"empty": empty})
            if mode == "legacy":
                items = {"result": items}
                text = '{"result":' + text + "}"
            assert not reply.is_error
            assert reply.structured_content == items
            assert reply.content[0].text == text, reply.content[0].text

        failed = await client.call_tool("temperature", {})
        assert failed.is_error and failed.structured_content is None
        assert failed.content[0].text == "Tool failed"


asyncio.run(existing())
asyncio.run(cached_output_schemas())
for mode in ("legacy", "2026-07-28"):
    asyncio.run(main(mode))
    asyncio.run(main(mode, empty=True))
    asyncio.run(compact_results(mode))
print("Python MCP passed")
