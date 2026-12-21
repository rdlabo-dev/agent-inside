import json

from mcp import MCPError, types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

from ._agent import Agent, resolve


def create_mcp_server(
    name, *, version, tools, allowed_hosts, context=None, auth=None, token_verifier=None, storage=None, approve=None
):
    if auth is not None or token_verifier is not None:
        if auth is None or token_verifier is None or not auth.resource_server_url or not auth.validate_token_resource:
            raise ValueError("OAuth needs a verifier and resource validation")
        if any(
            url.scheme != "https" or url.username or url.password or url.query or url.fragment
            for url in (auth.issuer_url, auth.resource_server_url)
        ):
            raise ValueError("Expected HTTPS OAuth URLs")
    catalog = {fn.__name__: fn for fn in tools}
    if len(catalog) != len(tools):
        raise ValueError("Duplicate tool name")
    actions = {key for key, fn in catalog.items() if hasattr(fn, "_prepare")}
    if actions and (not callable(approve) or storage is None):
        raise ValueError("MCP actions need storage and host approval")
    agent = Agent(None, tools=tools, storage=storage, version=version) if actions else None
    for key, fn in catalog.items():
        if fn.enabled is None:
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
            schema = (
                {
                    "type": "object",
                    "properties": {"status": {"type": "string"}, "text": {"type": "string"}},
                    "required": ["status", "text"],
                }
                if key in actions
                else fn.outputs.json_schema(mode="serialization")
            )
            if legacy(ctx, schema):
                schema = {"type": "object", "properties": {"result": schema}, "required": ["result"]}
            offered.append(
                types.Tool(
                    name=key,
                    description=fn.__doc__,
                    input_schema=fn.inputs.model_json_schema(),
                    output_schema=schema,
                    annotations=types.ToolAnnotations(read_only_hint=key not in actions),
                )
            )
        return types.ListToolsResult(tools=offered)

    async def call_tool(ctx, params):
        host = await access(ctx)
        fn = catalog.get(params.name)
        if fn is None or not fn.allowed(host):
            raise MCPError(types.INVALID_PARAMS, "Unknown tool")
        try:
            if params.name in actions:
                thread = agent.thread()
                offer = await thread._request(
                    "propose", host, proposal={"name": params.name, "args": params.arguments or {}}
                )
                if not offer.interrupt:
                    raise ValueError("Invalid proposal")
                interrupt_id = offer.interrupt.id
                approved = await resolve(approve(thread_id=thread.id, interrupt=offer.interrupt, context=host))
                if type(approved) is not bool:
                    raise TypeError("Expected a host decision")
                outcome = await thread.resume(interrupt_id=interrupt_id, approved=approved, context=host)
                if not outcome.action_status:
                    raise ValueError("Check the original thread")
                result = {"status": outcome.action_status, "text": outcome.text}
            else:
                result = await fn.invoke(params.arguments or {}, host)
                if legacy(ctx, fn.outputs.json_schema(mode="serialization")):
                    result = {"result": result}
            text = json.dumps(result, allow_nan=False)
            return types.CallToolResult(structured_content=result, content=[types.TextContent(type="text", text=text)])
        except Exception:  # noqa: BLE001 - never disclose host exceptions to MCP clients
            message = "Check the original change in the app. Do not retry." if params.name in actions else "Tool failed"
            return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text=message)])

    server = Server(
        name,
        version=version,
        on_list_tools=list_tools,
        on_call_tool=call_tool,
        get_tool_input_schema=lambda name: {},
    )
    return server.streamable_http_app(
        streamable_http_path=(auth.resource_server_url.path or "/") if auth else "/mcp",
        auth=auth,
        token_verifier=token_verifier,
        stateless_http=True,
        json_response=True,
        json_cancel_on_disconnect=True,
        transport_security=TransportSecuritySettings(allowed_hosts=allowed_hosts),
    )
