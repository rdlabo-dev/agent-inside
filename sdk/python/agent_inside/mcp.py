import json

from mcp import MCPError, types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

from ._agent import resolve


def create_mcp_server(name, *, version, tools, allowed_hosts, context=None):
    catalog = {fn.__name__: fn for fn in tools}
    if len(catalog) != len(tools):
        raise ValueError("Duplicate tool name")
    for key, fn in catalog.items():
        if not hasattr(fn, "invoke") or fn.enabled is None:
            raise ValueError(f"Declare enabled on MCP tool: {key}")

    async def access(ctx):
        return await resolve(context(ctx.request)) if context else None

    def legacy(ctx, schema):
        return ctx.protocol_version not in MODERN_PROTOCOL_VERSIONS and schema.get("type") != "object"

    async def list_tools(ctx, params):
        host = await access(ctx)
        offered = []
        for key, fn in catalog.items():
            if not fn.allowed(host):
                continue
            schema = fn.outputs.json_schema(mode="serialization")
            if legacy(ctx, schema):
                schema = {"type": "object", "properties": {"result": schema}, "required": ["result"]}
            offered.append(
                types.Tool(
                    name=key,
                    description=fn.__doc__,
                    input_schema=fn.inputs.model_json_schema(),
                    output_schema=schema,
                    annotations=types.ToolAnnotations(read_only_hint=True),
                )
            )
        return types.ListToolsResult(tools=offered)

    async def call_tool(ctx, params):
        host = await access(ctx)
        fn = catalog.get(params.name)
        if fn is None or not fn.allowed(host):
            raise MCPError(types.INVALID_PARAMS, "Unknown tool")
        try:
            result = await fn.invoke(params.arguments or {}, host)
            if legacy(ctx, fn.outputs.json_schema(mode="serialization")):
                result = {"result": result}
            text = json.dumps(result, allow_nan=False)
            return types.CallToolResult(
                structured_content=result, content=[types.TextContent(type="text", text=text)]
            )
        except Exception:  # noqa: BLE001 - never disclose host exceptions to MCP clients
            return types.CallToolResult(
                is_error=True, content=[types.TextContent(type="text", text="Tool failed")]
            )

    server = Server(
        name,
        version=version,
        on_list_tools=list_tools,
        on_call_tool=call_tool,
        get_tool_input_schema=lambda name: {},
    )
    return server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(allowed_hosts=allowed_hosts),
    )
