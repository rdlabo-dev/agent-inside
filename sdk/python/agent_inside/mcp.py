import json
import logging
import re
from collections.abc import Callable
from copy import deepcopy
from fractions import Fraction
from typing import Any
from urllib.parse import urlsplit

from jsonschema import Draft202012Validator, ValidationError
from jsonschema.validators import extend
from mcp import MCPError, types
from mcp.server import Extension, MCPServer, Server
from mcp.server.caching import CacheableMethod, CacheHint
from mcp.server.context import ServerRequestContext
from mcp.server.extension import compose_tool_call_handler
from mcp.server.request_state import RequestStateBoundary, RequestStateSecurity
from mcp.server.subscriptions import ListenHandler, SubscriptionBus
from mcp.server.transport_security import TransportSecuritySettings
from mcp.server.validation import wants_sampling_tools
from mcp.shared.inbound import find_invalid_x_mcp_header, x_mcp_header_map
from mcp_types import MISSING_REQUIRED_CLIENT_CAPABILITY
from mcp_types.version import MODERN_PROTOCOL_VERSIONS
from starlette.applications import Starlette

from ._agent import _standalone
from ._callbacks import resolve, tool_description
from ._log import RECEIPT_STATUS, observe
from ._types import _Approve, _McpToolOptions, _ScopedStorage, _Tools
from ._validation import input_schema


def _multiple_of(validator, step, value, schema):
    # Use the JSON decimals. Binary division can turn 19.99 / 0.01 into 1998.9999999999998.
    if validator.is_type(value, "number") and Fraction(str(value)) % Fraction(str(step)):
        yield ValidationError(f"{value} is not a multiple of {step}")


_InputValidator = extend(Draft202012Validator, {"multipleOf": _multiple_of})


def _check_inputs(session, pending):
    # The low-level Python server leaves this check to the registered handler.
    for request in (pending.input_requests or {}).values():
        if request.method == "roots/list":
            required = types.ClientCapabilities(roots=types.RootsCapability())
        elif request.method == "sampling/createMessage":
            tools = wants_sampling_tools(request.params.tools, request.params.tool_choice)
            required = types.ClientCapabilities(
                sampling=types.SamplingCapability(tools=types.SamplingToolsCapability() if tools else None)
            )
        else:
            mode = "url" if request.params.mode == "url" else "form"
            required = types.ClientCapabilities.model_validate({"elicitation": {mode: {}}})
        if not session.check_client_capability(required):
            raise MCPError(
                MISSING_REQUIRED_CLIENT_CAPABILITY,
                f"Missing client capability for {request.method}",
                data={"requiredCapabilities": required.model_dump(by_alias=True, exclude_none=True)},
            )


class _BearerVerifier:
    def __init__(self, verifier):
        self.verifier = verifier

    async def verify_token(self, token):
        # MCP 2.4 consumes exactly one of the spaces permitted by RFC 6750.
        token = token.lstrip(" ")
        if not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token):
            return None
        return await self.verifier.verify_token(token)


class _ConfiguredServer(MCPServer):
    """Bridge the pinned SDK's decorator API and its request-scoped tool handlers."""

    def add_request_handler(self, method, params_type, handler):
        if method in ("tools/list", "tools/call"):
            raise ValueError("Server already handles tools")
        self._lowlevel_server.add_request_handler(method, params_type, handler)

    def add_tool(self, fn, name=None, *args, **kwargs):
        if self._tool_manager.get_tool(name or fn.__name__) is not None:
            raise ValueError("Duplicate tool name")
        super().add_tool(fn, name, *args, **kwargs)

    def prepare(self, configure, tools):
        server = self._lowlevel_server
        defaults = dict(server._request_handlers)
        if configure is not None:
            configure(self)
        # MCPServer 2.4 preinstalls empty catalogs. Keep explicit handlers but
        # don't advertise or accept subscriptions for unconfigured catalogs.
        if not (
            self._resource_manager.list_resources()
            or self._resource_manager.list_templates()
            or self._resource_providers
        ):
            for method in ("resources/list", "resources/read", "resources/templates/list"):
                if server.get_request_handler(method) is defaults[method]:
                    del server._request_handlers[method]
        if not self._prompt_manager.list_prompts():
            for method in ("prompts/list", "prompts/get"):
                if server.get_request_handler(method) is defaults[method]:
                    del server._request_handlers[method]
        if any(self._tool_manager.get_tool(fn.__name__) is not None for fn in tools):
            raise ValueError("Duplicate tool name")
        # Resolve x-mcp-header against the caller-scoped combined listing.
        server.get_tool_input_schema = None
        return server


def create_mcp_server(
    name: str,
    *,
    version: str,
    tools: _Tools,
    tool_options: dict[str, _McpToolOptions[ServerRequestContext, types.InputRequiredResult, types.ContentBlock]]
    | None = None,
    title: str | None = None,
    description: str | None = None,
    icons: list[types.Icon] | None = None,
    website_url: str | None = None,
    instructions: str | None = None,
    extensions: list[Extension] | None = None,
    streaming: bool = False,
    request_state_key: bytes | str | None = None,
    cache_hints: dict[CacheableMethod, CacheHint] | None = None,
    subscriptions: SubscriptionBus | None = None,
    configure: Callable[[MCPServer], None] | None = None,
    allowed_hosts: list[str] | None = None,
    context: Callable[[Any], Any] | None = None,
    auth: Any = None,
    token_verifier: Any = None,
    storage: _ScopedStorage | None = None,
    approve: _Approve | None = None,
    preview: bool = True,
    logger: logging.Logger | None = None,
) -> Starlette:
    """Expose enabled tools to allowed hosts. Use tool_options for display hints, input requests and content blocks.
    Use MCPServer decorators in configure to register resources, prompts and completions. OAuth defaults to the host of the protected resource.
    Call storage with the trusted caller context and require human approval for actions.
    """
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
    config = dict(
        name=name,
        version=version,
        title=title,
        description=description,
        icons=icons,
        website_url=website_url,
        instructions=instructions,
        cache_hints=cache_hints,
    )
    security = (
        RequestStateSecurity.ephemeral()
        if request_state_key is None
        else RequestStateSecurity(keys=[request_state_key])
    )
    native = None
    if configure is not None or extensions:
        native = _ConfiguredServer(
            **config,
            extensions=extensions,
            request_state_security=security,
            subscriptions=subscriptions if subscriptions is not None else False,
            log_level=None,
        )
        server = native.prepare(configure, tools)
    else:
        server = Server(**config)
        server.middleware.append(RequestStateBoundary(security, default_audience=name))
    _install_tools(
        server,
        native=native,
        extensions=extensions,
        tools=tools,
        tool_options=tool_options,
        context=context,
        storage=storage,
        approve=approve,
        preview=preview,
        logger=logger,
    )
    if subscriptions is not None:
        listen = ListenHandler(subscriptions)

        async def subscribe(ctx, params):
            caps = server.get_capabilities(protocol_version=ctx.protocol_version)
            requested = params.notifications
            honored = types.SubscriptionFilter(
                tools_list_changed=requested.tools_list_changed if caps.tools and caps.tools.list_changed else None,
                prompts_list_changed=requested.prompts_list_changed
                if caps.prompts and caps.prompts.list_changed
                else None,
                resources_list_changed=requested.resources_list_changed
                if caps.resources and caps.resources.list_changed
                else None,
                resource_subscriptions=requested.resource_subscriptions
                if caps.resources and caps.resources.subscribe
                else None,
            )
            return await listen(ctx, params.model_copy(update={"notifications": honored}))

        server.add_request_handler("subscriptions/listen", types.SubscriptionsListenRequestParams, subscribe)
    return server.streamable_http_app(
        streamable_http_path=(auth.resource_server_url.path or "/") if auth else "/mcp",
        auth=auth,
        token_verifier=_BearerVerifier(token_verifier) if token_verifier is not None else None,
        stateless_http=True,
        json_response=not streaming,
        json_cancel_on_disconnect=True,
        transport_security=TransportSecuritySettings(allowed_hosts=allowed_hosts),
    )


def register_tools(
    server: Server,
    *,
    tools: _Tools,
    tool_options: dict[str, _McpToolOptions[ServerRequestContext, types.InputRequiredResult, types.ContentBlock]]
    | None = None,
    context: Callable[[Any], Any] | None = None,
    storage: _ScopedStorage | None = None,
    approve: _Approve | None = None,
    preview: bool = True,
    logger: logging.Logger | None = None,
) -> Server:
    """Install the tool handlers on a host's server before connecting a transport. For actions, storage is a factory receiving the trusted caller context."""
    if any(server.get_request_handler(method) is not None for method in ("tools/list", "tools/call")):
        raise ValueError("Server already handles tools")
    return _install_tools(
        server,
        tools=tools,
        tool_options=tool_options,
        context=context,
        storage=storage,
        approve=approve,
        preview=preview,
        logger=logger,
    )


def _install_tools(
    server, *, tools, tool_options, context, storage, approve, preview, logger, native=None, extensions=None
):
    if native:
        native_list = server.get_request_handler("tools/list").handler
        native_call = server.get_request_handler("tools/call").handler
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
    settings = tool_options or {}
    renderers = {}
    requests = {}
    validators = {}
    if settings.keys() - catalog.keys():
        raise ValueError("Unknown MCP tool")
    fields = {}
    for key, fn in catalog.items():
        if fn.enabled is None:
            raise ValueError(f"Declare enabled on MCP tool: {key}")
        extra = dict(settings.get(key, {}))
        if "content" in extra:
            renderers[key] = extra.pop("content")
        if "request_input" in extra:
            requests[key] = extra.pop("request_input")
        if extra.keys() - {"title", "icons", "annotations", "_meta"}:
            raise ValueError(f"Unexpected tool metadata for {key}")
        hints = types.ToolAnnotations.model_validate(extra.get("annotations", {}))
        read = key not in actions
        if hints.read_only_hint is not None and hints.read_only_hint != read:
            raise ValueError(f"Contradictory readOnlyHint for {key}")
        extra["annotations"] = hints.model_copy(update={"read_only_hint": read})
        extra["description"] = tool_description(fn)
        schema = extra["input_schema"] = input_schema(fn.inputs)
        fields[key] = extra
        if key in requests:
            # Validate the wire shape without applying the tool's Pydantic transforms twice.
            validators[key] = _InputValidator(schema)
        if reason := find_invalid_x_mcp_header(schema):
            raise ValueError(f"Invalid x-mcp-header for {key}: {reason}")
        if server.get_tool_input_schema is not None and x_mcp_header_map(schema):
            raise ValueError(f"Remove get_tool_input_schema to validate x-mcp-header for {key}")

    async def access(ctx):
        return await resolve(context(ctx.request)) if context else None

    def needs_wrapper(ctx, fn, schema=None):
        if ctx.protocol_version in MODERN_PROTOCOL_VERSIONS:
            return False
        if schema is None:
            schema = fn.outputs.json_schema(mode="serialization")
        return schema.get("type") != "object"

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
            if needs_wrapper(ctx, fn, schema):
                # Preserve the document root for local references inside the legacy envelope.
                root = {key: schema.pop(key) for key in ("$schema", "$id", "$defs") if key in schema}
                schema = {**root, "type": "object", "properties": {"result": schema}, "required": ["result"]}
            offered.append(types.Tool(name=key, output_schema=schema, **fields[key]))
        if native:
            offered.extend((await native_list(ctx, params)).tools)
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
        if params.name in requests:
            try:
                validators[params.name].validate(params.arguments or {})
                pending = await resolve(requests[params.name](ctx))
                if pending is not None and not isinstance(pending, types.InputRequiredResult):
                    raise TypeError("Expected an input request")
            except Exception:  # noqa: BLE001 - do not expose host errors
                return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text="Tool failed")])
            if pending is not None:
                if ctx.protocol_version not in MODERN_PROTOCOL_VERSIONS:
                    return types.CallToolResult(
                        is_error=True,
                        content=[
                            types.TextContent(type="text", text="Additional input requires MCP 2026-07-28 or later.")
                        ],
                    )
                _check_inputs(ctx.session, pending)
                return pending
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
            render = renderers.get(params.name)
            wire = result
            if params.name not in actions and needs_wrapper(ctx, fn):
                wire = {"result": result}
            if render:
                try:
                    reply = types.CallToolResult(structured_content=wire, content=render(deepcopy(result)))
                    reply.model_dump_json()
                    return reply
                except Exception:  # noqa: BLE001 - preserve the confirmed result if presentation fails
                    pass
            text = json.dumps(wire, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            return types.CallToolResult(structured_content=wire, content=[types.TextContent(type="text", text=text)])
        except Exception:  # noqa: BLE001 - never disclose host exceptions to MCP clients
            message = "Check the original change in the app. Do not retry." if params.name in actions else "Tool failed"
            return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text=message)])

    # MCP 2.4 drops explicit None during result serialization. Every successful
    # read here supplies structured content, including JSON null on modern clients.
    async def preserve_null(ctx, call_next):
        result = await call_next(ctx)
        if (
            ctx.method == "tools/call"
            and (ctx.params or {}).get("name") in catalog
            and result.get("resultType") == "complete"
            and not result.get("isError")
        ):
            result.setdefault("structuredContent", None)
        return result

    managed = compose_tool_call_handler(extensions, call_tool) if extensions else call_tool

    async def dispatch(ctx, params):
        if native and params.name not in catalog:
            state = request_state(ctx)
            if hasattr(state, "agent_inside_listing") and params.name not in state.agent_inside_listing:
                raise MCPError(types.INVALID_PARAMS, "Unknown tool")
            return await native_call(ctx, params)
        return await managed(ctx, params)

    server.middleware.append(preserve_null)
    server.add_request_handler("tools/list", types.PaginatedRequestParams, list_tools)
    server.add_request_handler("tools/call", types.CallToolRequestParams, dispatch)
    return server
