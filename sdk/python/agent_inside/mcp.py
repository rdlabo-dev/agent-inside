import json
import logging
import re
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit

from mcp import MCPError, types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp.shared.inbound import find_invalid_x_mcp_header, x_mcp_header_map
from mcp_types.version import MODERN_PROTOCOL_VERSIONS
from starlette.applications import Starlette

from ._agent import _standalone
from ._callbacks import resolve, tool_description
from ._log import RECEIPT_STATUS, observe
from ._types import _Approve, _ScopedStorage, _Tools


class _BearerVerifier:
    def __init__(self, verifier):
        self.verifier = verifier

    async def verify_token(self, token):
        # MCP 2.4 consumes exactly one of the spaces permitted by RFC 6750.
        token = token.lstrip(" ")
        if not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token):
            return None
        return await self.verifier.verify_token(token)


def create_mcp_server(
    name: str,
    *,
    version: str,
    tools: _Tools,
    allowed_hosts: list[str] | None = None,
    context: Callable[[Any], Any] | None = None,
    auth: Any = None,
    token_verifier: Any = None,
    storage: _ScopedStorage | None = None,
    approve: _Approve | None = None,
    preview: bool = True,
    logger: logging.Logger | None = None,
) -> Starlette:
    """Expose enabled tools to allowed hosts. OAuth defaults to the host of the protected resource. Call storage with the trusted caller context and require human approval for actions."""
    if auth is not None or token_verifier is not None:
        if auth is None or token_verifier is None or not auth.resource_server_url or not auth.validate_token_resource:
            raise ValueError("OAuth needs a verifier and resource validation")
        if any(
            url.scheme != "https" or url.username or url.password or url.query or url.fragment
            for url in (auth.issuer_url, auth.resource_server_url)
        ):
            raise ValueError("Expected HTTPS OAuth URLs")
        if allowed_hosts is None:
            allowed_hosts = [urlsplit(str(auth.resource_server_url)).netloc]
    if (
        not isinstance(allowed_hosts, list)
        or not allowed_hosts
        or any(not isinstance(host, str) or not host.strip() for host in allowed_hosts)
    ):
        raise ValueError("Supply allowed_hosts or an OAuth resource URL")
    server = Server(name, version=version)
    register_tools(
        server, tools=tools, context=context, storage=storage, approve=approve, preview=preview, logger=logger
    )
    return server.streamable_http_app(
        streamable_http_path=(auth.resource_server_url.path or "/") if auth else "/mcp",
        auth=auth,
        token_verifier=_BearerVerifier(token_verifier) if token_verifier is not None else None,
        stateless_http=True,
        json_response=True,
        json_cancel_on_disconnect=True,
        transport_security=TransportSecuritySettings(allowed_hosts=allowed_hosts),
    )


def register_tools(
    server: Server,
    *,
    tools: _Tools,
    context: Callable[[Any], Any] | None = None,
    storage: _ScopedStorage | None = None,
    approve: _Approve | None = None,
    preview: bool = True,
    logger: logging.Logger | None = None,
) -> Server:
    """Install the tool handlers on a host's server before connecting a transport. For actions, storage is a factory receiving the trusted caller context."""
    if any(server.get_request_handler(method) is not None for method in ("tools/list", "tools/call")):
        raise ValueError("Server already handles tools")
    catalog = {fn.__name__: fn for fn in tools}
    if len(catalog) != len(tools):
        raise ValueError("Duplicate tool name")
    actions = {key for key, fn in catalog.items() if hasattr(fn, "_prepare")}
    if type(preview) is not bool or (not preview and approve is not None):
        raise ValueError("Expected boolean preview and approval only for previews")
    if storage is not None and not callable(storage):
        raise TypeError("Expected an MCP storage factory")
    if actions and ((preview and not callable(approve)) or storage is None):
        raise ValueError("MCP actions need storage and host approval")
    ids = [fn.id for fn in tools if fn.id is not None]
    if len(set(ids)) != len(ids):
        raise ValueError("Duplicate tool id")
    runtimes = {key: _standalone(catalog[key], server.version, logger) for key in actions}
    inputs = {}
    descriptions = {}
    for key, fn in catalog.items():
        if fn.enabled is None:
            raise ValueError(f"Declare enabled on MCP tool: {key}")
        descriptions[key] = tool_description(fn)
        schema = inputs[key] = fn.inputs.model_json_schema()
        if reason := find_invalid_x_mcp_header(schema):
            raise ValueError(f"Invalid x-mcp-header for {key}: {reason}")
        if server.get_tool_input_schema is not None and x_mcp_header_map(schema):
            raise ValueError(f"Remove get_tool_input_schema to validate x-mcp-header for {key}")

    async def access(ctx):
        return await resolve(context(ctx.request)) if context else None

    def legacy(ctx, schema):
        return ctx.protocol_version not in MODERN_PROTOCOL_VERSIONS and schema.get("type") != "object"

    def request_state(ctx):
        return getattr(ctx.request, "state", None) if ctx.protocol_version in MODERN_PROTOCOL_VERSIONS else None

    async def list_tools(ctx, params):
        # MCP 2.4 can ask for a scoped listing before dispatching tools/call.
        # If that lookup fails the SDK skips header checks. Do not proceed in that case.
        state = request_state(ctx)
        if state is not None:
            state.agent_inside_listing = {}
        host = await access(ctx)
        offered = []
        for key, fn in catalog.items():
            if not fn._allowed(host):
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
                # Preserve the document root for local references inside the legacy envelope.
                root = {key: schema.pop(key) for key in ("$schema", "$id", "$defs") if key in schema}
                schema = {**root, "type": "object", "properties": {"result": schema}, "required": ["result"]}
            offered.append(
                types.Tool(
                    name=key,
                    description=descriptions[key],
                    input_schema=inputs[key],
                    output_schema=schema,
                    annotations=types.ToolAnnotations(read_only_hint=key not in actions),
                )
            )
        listing = types.ListToolsResult(tools=offered)
        if state is not None:
            state.agent_inside_listing = {entry.name: host for entry in offered}
        return listing

    async def call_tool(ctx, params):
        state = request_state(ctx)
        if hasattr(state, "agent_inside_listing"):
            listing = state.agent_inside_listing
            if params.name not in listing:
                raise MCPError(types.INVALID_PARAMS, "Unknown tool")
            host = listing[params.name]
        else:
            host = await access(ctx)
        fn = catalog.get(params.name)
        if fn is None or not fn._allowed(host):
            raise MCPError(types.INVALID_PARAMS, "Unknown tool")
        try:
            if params.name in actions:
                scoped_storage = storage(host)
                agent = runtimes[params.name]
                outcome = await agent._propose(
                    params.arguments or {},
                    context=host,
                    storage=scoped_storage,
                    preview=preview,
                )
                if preview:
                    offer = outcome
                    if offer.status != "pending" or not offer.thread_id:
                        raise ValueError("Missing approval")
                    action_id = offer.action_id
                    approved = await resolve(approve(offer=offer, context=host))
                    if type(approved) is not bool:
                        raise TypeError("Expected a host decision")
                    outcome = await agent.run(
                        action_id=action_id,
                        action="approve" if approved else "reject",
                        context=host,
                        storage=scoped_storage,
                    )
                    if outcome.status == "pending":
                        return types.CallToolResult(
                            is_error=True,
                            content=[
                                types.TextContent(
                                    type="text",
                                    text="The terms changed. Review the updated terms in the app. Do not retry.",
                                )
                            ],
                        )
                status = RECEIPT_STATUS.get(outcome.status)
                if not status:
                    raise ValueError("Check the original thread")
                result = {"status": status, "text": outcome.output}
            else:
                result = await observe(logger, "read", params.name, fn._invoke(params.arguments or {}, host))
                if legacy(ctx, fn.outputs.json_schema(mode="serialization")):
                    result = {"result": result}
            text = json.dumps(result, allow_nan=False)
            return types.CallToolResult(structured_content=result, content=[types.TextContent(type="text", text=text)])
        except Exception:  # noqa: BLE001 - never disclose host exceptions to MCP clients
            message = "Check the original change in the app. Do not retry." if params.name in actions else "Tool failed"
            return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text=message)])

    # MCP 2.4 drops explicit None during result serialization. Every successful
    # read here supplies structured content, including JSON null on modern clients.
    async def preserve_null(ctx, call_next):
        result = await call_next(ctx)
        if ctx.method == "tools/call" and result.get("resultType") == "complete" and not result.get("isError"):
            result.setdefault("structuredContent", None)
        return result

    server.middleware.append(preserve_null)
    server.add_request_handler("tools/list", types.PaginatedRequestParams, list_tools)
    server.add_request_handler("tools/call", types.CallToolRequestParams, call_tool)
    return server
