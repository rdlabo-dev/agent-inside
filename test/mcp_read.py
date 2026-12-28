import asyncio
import json
from types import SimpleNamespace
from typing import Annotated, Literal
from unittest.mock import AsyncMock

import httpx2
from agent_inside import Agent, memory_storage, tool
from agent_inside._turn import Turn
from agent_inside._validation import input_schema
from agent_inside.mcp import create_mcp_server, register_tools
from agent_inside.providers import chat
from jsonschema import Draft202012Validator
from jsonschema.validators import validator_for
from mcp import Client, MCPError, types
from mcp.client.streamable_http import streamable_http_client
from mcp.server import Server
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, TypeAdapter
from tools import booking, calls, tables


def same_validation(before, after, examples):
    for schema in (before, after):
        validator = validator_for(schema, default=Draft202012Validator)(schema)
        assert [validator.is_valid(value) for value, _ in examples] == [valid for _, valid in examples], schema


def compaction_keeps_validation():
    string = {"type": "string"}

    def strict(*names):
        fields = {name: {**string, "title": name.title()} for name in names}
        return {"type": "object", "properties": fields, "required": list(names), "additionalProperties": False}

    dialect = "https://json-schema.org/draft/2020-12/schema"
    open_status = {"status": "paid"}
    receipt = {"status": "paid", "receipt": "r1"}
    extra = {"status": "paid", "other": "x"}
    branches = [strict("status"), strict("status", "receipt")]
    refs = [{"$ref": "#/$defs/Open"}, {"$ref": "#/$defs/Paid"}]
    cases = [
        ({"oneOf": branches}, [(open_status, True), (receipt, True), (extra, False), ({}, False)]),
        ({"anyOf": branches}, [(open_status, True), (receipt, True), (extra, False)]),
        ({"$defs": {"Open": branches[0], "Paid": branches[1]}, "oneOf": refs}, [(receipt, True), (extra, False)]),
        ({"not": strict("status")}, [(open_status, False), (receipt, True)]),
        (
            {"if": strict("status"), "then": {"required": ["id"]}, "else": {"required": ["receipt"]}},
            [(open_status, False), (receipt, True), (extra, False)],
        ),
        ({"allOf": [strict("status")]}, [(open_status, True), (receipt, False)]),
        (
            {"oneOf": [{"type": "integer", "maximum": 9007199254740991}, {"type": "number", "minimum": 2**53}]},
            [(1, True), (2**60, True), (1.5, False)],
        ),
        ({"not": {"type": "string", "format": "date", "pattern": "^2"}}, [("2026", False), ("soon", True)]),
    ]
    for body, examples in cases:
        schema = {"$schema": dialect, **body}
        described = Turn.describe("Find", json.dumps(schema)).removeprefix("Find\nOutput: ")
        for compacted in [described, Turn.input_schema("find", json.dumps(schema))]:
            assert "$schema" not in compacted and '"title"' not in compacted
            same_validation(schema, json.loads(compacted), examples)

    # A title is data inside values and a field name inside properties.
    data = {"title": "Title", "$schema": dialect}
    named = {
        "$defs": {"title": {"title": "Title", "type": "object", "properties": {"title": {**string, "title": "Title"}}}},
        "type": "object",
        "properties": {
            "title": {"$ref": "#/$defs/title", "default": data, "examples": [data]},
            "exact": {"const": data},
            "choice": {"enum": [data]},
            "again": {"$ref": "#/$defs/title/properties/title"},
        },
        "dependentSchemas": {"exact": {"title": "exact", "required": ["title"]}},
    }
    compacted = json.loads(Turn.input_schema("find", json.dumps(named)))
    assert compacted["$defs"] == {"title": {"type": "object", "properties": {"title": string}}}
    assert list(compacted["properties"]) == ["title", "exact", "choice", "again"]
    assert compacted["properties"]["title"] == named["properties"]["title"]
    assert compacted["properties"]["exact"] == {"const": data}
    assert compacted["properties"]["choice"] == {"enum": [data]}
    examples = [
        ({"title": {"title": "a"}, "exact": data, "choice": data}, True),
        ({"exact": data}, False),
        ({"choice": {"title": "title"}}, False),
        ({"again": 1}, False),
    ]
    same_validation(named, compacted, examples)

    class Cat(BaseModel):
        model_config = ConfigDict(extra="forbid")
        kind: Literal["cat"]
        title: str

    class Dog(BaseModel):
        model_config = ConfigDict(extra="forbid")
        kind: Literal["dog"]
        friends: list["Cat | Dog"] = []

    pets = TypeAdapter(Annotated[Cat | Dog, Field(discriminator="kind")]).json_schema()
    cat = {"kind": "cat", "title": "t"}
    examples = [(cat, True), ({"kind": "dog", "friends": [cat]}, True), ({**cat, "kind": "dog"}, False)]
    same_validation(pets, json.loads(Turn.input_schema("find", json.dumps(pets))), examples)

    tuple_schema = {"$schema": "http://json-schema.org/draft-07/schema#", "items": [string], "additionalItems": False}
    compacted = json.loads(Turn.input_schema("find", json.dumps(tuple_schema)))
    same_validation(tuple_schema, compacted, [(["a"], True), ([1], False), (["a", "b"], False)])


compaction_keeps_validation()


async def compact_schemas():
    class Open(BaseModel):
        model_config = ConfigDict(extra="forbid")
        status: str

    class Paid(Open):
        receipt: str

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


asyncio.run(existing())
for mode in ("legacy", "2026-07-28"):
    asyncio.run(main(mode))
    asyncio.run(main(mode, empty=True))
print("Python MCP passed")
