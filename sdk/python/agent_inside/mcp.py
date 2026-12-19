"""Serve request-scoped Python tools over MCP Streamable HTTP."""

import json
import re
from collections import deque
from time import monotonic

from mcp import MCPError, types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

from . import Agent
from ._mcp_tools import tool_fields
from ._tools import Operations, tool_kind
from ._turn import Turn, accepts_arguments
from ._utils import _invoke, _wire

__all__ = ["create_mcp_server"]

_ACTION_OUTPUT = {
    "type": "object",
    "required": ["status"],
    "additionalProperties": False,
    "properties": {
        "status": {
            "type": "string",
            "enum": [
                "completed",
                "confirmation_required",
                "outcome_unknown",
                "not_executed",
                "thread_conflict",
                "cancelled",
            ],
        }
    },
}


def _approval_check():
    return types.InputRequiredResult(
        input_requests={
            "approval": types.ElicitRequest(
                params=types.ElicitRequestFormParams(
                    message="Review the change in the app, then check for approval.",
                    requested_schema={
                        "type": "object",
                        "properties": {"recheck": {"type": "boolean", "title": "Check for approval in the app"}},
                        "required": ["recheck"],
                    },
                )
            )
        }
    )


def _output_schema(ctx, output):
    if not output or ctx.protocol_version in MODERN_PROTOCOL_VERSIONS or output.get("type") == "object":
        return output

    # Older clients receive records directly, and all other values under result.
    def wrapped(item):
        return {"type": "object", "properties": {"result": item}, "required": ["result"]}

    if "anyOf" in output:
        return {
            "type": "object",
            "anyOf": [item if item.get("type") == "object" else wrapped(item) for item in output["anyOf"]],
        }
    return wrapped(output)


def _error(message):
    return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text=message)])


async def _direct(operations, name, args, context, operation, journal):
    """MCP supplies a validated call directly. Only the host can grant approval."""
    catalog = _wire([operations.catalog[name]])
    call = _wire({"name": name, "args": args})

    async def begin():
        turn = Turn(1, catalog)
        saved = await _invoke(journal.load)
        return turn, json.loads(turn.begin_action(operation, call, _wire(saved)))

    turn, request = await begin()
    dispatched = False
    while True:
        if "complete" in request:
            return "completed"
        if "stop" in request:
            if "pending" in request and await _invoke(journal.pending, request["pending"]) is not True:
                return "thread_conflict"
            if dispatched and request["stop"] == "thread_conflict":
                return "outcome_unknown"
            return request["stop"]
        reconciling = "reconcile" in request
        dispatched = dispatched or "execute" in request or reconciling
        try:
            reply = await operations.action_step(request, journal, operation, None, context)
            request = json.loads(turn.step(_wire({"value": reply})))
        except Exception:
            if not dispatched:
                raise
            if reconciling:
                return "outcome_unknown"
            # Only a durable matching claim may enter reconciliation.
            # Never replay approval or execution after a lost response.
            try:
                turn, request = await begin()
            except Exception:
                return "outcome_unknown"
            if "reconcile" not in request:
                return "outcome_unknown"


def create_mcp_server(
    name,
    *,
    tools,
    allowed_hosts,
    allowed_origins=(),
    version="",
    max_calls_per_second=100,
    max_result_bytes=1024 * 1024,
    page_size=None,
    context=None,
    operation=None,
    approve=None,
    contract_version=None,
    tool_metadata=None,
    title=None,
    description=None,
    instructions=None,
    website_url=None,
    icons=None,
    on_list_resources=None,
    on_list_resource_templates=None,
    on_read_resource=None,
    on_list_prompts=None,
    on_get_prompt=None,
    on_completion=None,
):
    """Serve tools directly, from a request resolver or from an existing Agent at /mcp."""
    security = TransportSecuritySettings(allowed_hosts=allowed_hosts, allowed_origins=allowed_origins)
    if type(max_calls_per_second) is not int or max_calls_per_second < 1:
        raise ValueError("Expected a positive call limit")
    if type(max_result_bytes) is not int or max_result_bytes < 256:
        raise ValueError("Expected a result limit of at least 256 bytes")
    if page_size is not None and (type(page_size) is not int or page_size < 1):
        raise ValueError("Expected a positive page size")
    if approve is not None and (not callable(approve) or contract_version is None or operation is None):
        raise ValueError("Approval requires a callback, contract_version and operation")
    calls = deque()
    metadata = {}
    hints = {"destructiveHint", "idempotentHint", "openWorldHint"}
    for fn, item in (tool_metadata or {}).items():
        if not callable(fn) or set(item) - hints - {"title", "icons", "_meta"}:
            raise ValueError("Expected MCP metadata keyed by a tool function")
        metadata[fn] = (
            {k: v for k, v in item.items() if k not in hints},
            {k: v for k, v in item.items() if k in hints},
        )

    def bind(source):
        if isinstance(source, Agent):
            if approve is not None or contract_version is not None:
                raise ValueError("The Agent already owns approval and contract version")
            return source._operations
        if operation is None or contract_version is None:
            source = (fn for fn in source if tool_kind(fn) != "action")
        return Operations(source, approve=approve, contract_version=contract_version)

    # Static definitions are bound once. Access is still resolved for each request.
    fixed = None if callable(tools) and not isinstance(tools, Agent) else bind(tools)
    if metadata and fixed is not None and metadata.keys() - {fixed.handler(name) for name, _ in fixed.mcp_specs()}:
        raise ValueError("Expected metadata for a registered tool")

    def pages(handler, field):
        if handler is None or page_size is None:
            return handler

        async def page(ctx, params):
            result = await handler(ctx, params)
            items = getattr(result, field)
            cursor = getattr(params, "cursor", None)
            start = 0
            if cursor is not None:
                if (
                    not re.fullmatch(r"[1-9][0-9]{0,15}", cursor)
                    or int(cursor) >= len(items)
                    or int(cursor) % page_size
                ):
                    raise MCPError(types.INVALID_PARAMS, "Invalid cursor")
                start = int(cursor)
            end = start + page_size
            return result.model_copy(
                update={field: items[start:end], "next_cursor": str(end) if end < len(items) else None}
            )

        return page

    async def catalog(ctx, selected=None):
        # A list response never grants access. Resolve the host context on each call.
        entries = {}
        try:
            private = await _invoke(context, ctx.request) if context else None
            operations = fixed if fixed is not None else bind(await _invoke(tools, ctx.request))
            for key, spec in operations.mcp_specs():
                if selected is not None and key != selected:
                    continue
                if spec["kind"] == "action" and (operation is None or not operations.versioned):
                    continue
                if not await operations.allowed(key, private):
                    continue
                if not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", key):
                    raise ValueError("Invalid MCP tool name")
                entries[key] = (operations, private, spec)
        except Exception:
            raise MCPError(types.INTERNAL_ERROR, "Tool catalog unavailable") from None
        return entries

    async def list_tools(ctx, params):
        offered = []
        for key, (operations, _, spec) in (await catalog(ctx)).items():
            read = spec["kind"] != "action"
            fields = tool_fields(operations, key)
            output = fields["outputSchema"] if read else _ACTION_OUTPUT
            public, annotations = metadata.get(operations.handler(key), ({}, {}))
            offered.append(
                types.Tool(
                    name=fields["name"],
                    description=fields["description"],
                    input_schema=fields["inputSchema"],
                    output_schema=_output_schema(ctx, output),
                    **public,
                    annotations=types.ToolAnnotations(read_only_hint=read, **annotations),
                )
            )
        return types.ListToolsResult(tools=offered)

    async def call_tool(ctx, params):
        entry = (await catalog(ctx, params.name)).get(params.name)
        if entry is None:
            raise MCPError(types.INVALID_PARAMS, "Unknown tool")
        now = monotonic()
        while calls and calls[0] <= now - 1:
            calls.popleft()
        if len(calls) >= max_calls_per_second:
            return _error("Rate limit exceeded")
        calls.append(now)
        try:
            args = params.arguments or {}
            operations, private, spec = entry
            if not accepts_arguments(_wire(spec["parameters"]), _wire(args)):
                return _error("Invalid arguments")
            args = operations.arguments(params.name, args)
            failed = False
            if spec["kind"] == "action":
                responses = params.input_responses
                if responses is not None:
                    approval = responses.get("approval")
                    if (
                        not isinstance(approval, types.ElicitResult)
                        or approval.action != "accept"
                        or (approval.content or {}).get("recheck") is not True
                    ):
                        return _error("Approval check cancelled")
                op, journal = await _invoke(operation, ctx.request, params.name, json.loads(_wire(args)))
                status = await _direct(operations, params.name, args, private, op, journal)
                caps = ctx.session.client_capabilities
                if (
                    status == "confirmation_required"
                    and responses is None
                    and ctx.protocol_version in MODERN_PROTOCOL_VERSIONS
                    and caps
                    and caps.elicitation
                    and caps.elicitation.form is not None
                ):
                    return _approval_check()
                data = {"status": status}
                failed = status not in ("completed", "confirmation_required")
            elif spec["kind"] == "proposal":
                await operations.require(params.name, private)
                data = {"proposal": {"name": params.name, "args": args}}
            else:
                data = await operations.read(params.name, args, private)
            if ctx.protocol_version not in MODERN_PROTOCOL_VERSIONS and not isinstance(data, dict):
                data = {"result": data}
            text = _wire(data)
            result = types.CallToolResult(
                is_error=failed,
                content=[types.TextContent(type="text", text=text)],
                structured_content=json.loads(text),
            )
            if (
                len(result.model_dump_json(by_alias=True, exclude_none=True, exclude_unset=True).encode())
                > max_result_bytes
            ):
                return _error("Result too large")
            return result
        except Exception:
            return _error("Tool failed")

    # No Python parameter maps to a transport header. Avoid a second tools/list
    # and permission lookup during the SDK's Mcp-Param header check.
    server = Server(
        name,
        version=version,
        title=title,
        description=description,
        instructions=instructions,
        icons=icons,
        website_url=website_url,
        on_list_tools=pages(list_tools, "tools"),
        on_call_tool=call_tool,
        on_list_resources=pages(on_list_resources, "resources"),
        on_list_resource_templates=pages(on_list_resource_templates, "resource_templates"),
        on_read_resource=on_read_resource,
        on_list_prompts=pages(on_list_prompts, "prompts"),
        on_get_prompt=on_get_prompt,
        on_completion=on_completion,
        get_tool_input_schema=lambda name: {},
    )
    return server.streamable_http_app(stateless_http=True, json_response=True, transport_security=security)
