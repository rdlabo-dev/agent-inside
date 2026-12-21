"""Serve request-scoped Python tools over MCP Streamable HTTP."""

import hashlib
import json
import re
import struct
import uuid
from collections import deque
from copy import deepcopy
from time import monotonic

from mcp import MCPError, types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

from ._mcp_tools import tool_fields
from ._tools import Operations
from ._turn import Turn, accepts_arguments
from ._utils import _invoke, _wire

__all__ = ["create_mcp_server"]

_ACTION_OUTPUT = {
    "type": "object",
    "required": ["status"],
    "additionalProperties": False,
    "properties": {
        "text": {"type": "string"},
        "outputOmitted": {"const": True},
        "status": {
            "type": "string",
            "enum": [
                "completed",
                "confirmation_required",
                "outcome_unknown",
                "not_executed",
                "version_conflict",
                "thread_conflict",
                "cancelled",
            ],
        },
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


def _wrap_page(operations, key):
    # Legacy MCP projects the entire union under result unless its root is an object.
    output = operations.specs[key].get("outputSchema")
    return operations.handler(key).paginate and output is not None and output.get("type") != "object"


def _output_schema(ctx, output, wrap_page):
    if not output or ctx.protocol_version in MODERN_PROTOCOL_VERSIONS or output.get("type") == "object":
        return output

    # Older clients receive records directly, and all other values under result.
    def wrapped(item):
        return {"type": "object", "properties": {"result": item}, "required": ["result"]}

    if "anyOf" in output and not wrap_page:
        return {
            "type": "object",
            "anyOf": [item if item.get("type") == "object" else wrapped(item) for item in output["anyOf"]],
        }
    return wrapped(output)


def _error(message):
    return types.CallToolResult(is_error=True, content=[types.TextContent(type="text", text=message)])


def _canonical(value):
    """Match the MCP adapter's tagged JSON, UTF-16 field ordering and binary64 numbers."""
    if isinstance(value, dict):
        return ["object", [[k, _canonical(value[k])] for k in sorted(value, key=lambda k: k.encode("utf-16-be"))]]
    if isinstance(value, list):
        return ["array", [_canonical(item) for item in value]]
    if type(value) in (int, float):
        if isinstance(value, int) and int(float(value)) != value:
            raise ValueError("Approval input loses precision")
        return ["number", format(int.from_bytes(struct.pack(">d", value or 0), "big"), "x")]
    return value


class _Approval:
    """One call. The host atomically consumes a matching grant and supplies the business key."""

    def __init__(self, consume, request):
        self.consume = consume
        self.request = request
        self.record = None
        self.key = None

    def load(self):
        return self.record

    async def approve(self, record):
        call = record["call"]
        preview = record["previewResult"]
        data = _canonical([record["contractVersion"], call["name"], call["args"], preview])
        match = hashlib.sha256(_wire(data).encode()).hexdigest()
        offer = dict(key=match, name=call["name"], input=call["args"], preview=preview)
        key = await _invoke(self.consume, self.request, deepcopy(offer))
        if not isinstance(key, str) or not key.strip():
            return False
        self.key = key
        self.record = record
        return dict(approved=record, authorized=True, valid=True, revision=preview["revision"])

    def claim(self, record):
        if not self.key or self.record != {**record, "state": "pending"}:
            return False
        self.record = record
        return dict(claimed=record, authorized=True, valid=True, revision=record["previewResult"]["revision"])

    def pending(self, record):
        # The host keeps the unapproved quote and decides whether to offer it again.
        return True

    def reconcile(self, call):
        return {"status": "unknown"}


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
            result = {"status": "completed"}
            if operations.handler(name).project is not None:
                result["text"] = request["complete"]
            return result
        if "stop" in request:
            if "pending" in request and await _invoke(journal.pending, request["pending"]) is not True:
                return {"status": "thread_conflict"}
            if dispatched and request["stop"] == "thread_conflict":
                return {"status": "outcome_unknown"}
            return {"status": request["stop"]}
        reconciling = "reconcile" in request
        dispatched = dispatched or "execute" in request or reconciling
        try:
            key = journal.key if isinstance(journal, _Approval) else operation
            if isinstance(journal, _Approval) and "claim" in request:
                claim = request["claim"]
                current = await operations.action_step(
                    {"preview": deepcopy(claim["call"])}, journal, context, operation=key
                )
                if _canonical(json.loads(_wire(current))) != _canonical(claim["previewResult"]):
                    return {"status": "confirmation_required"}
            reply = await operations.action_step(request, journal, context, operation=key)
            request = json.loads(turn.step(_wire({"value": reply})))
        except Exception:
            if not dispatched:
                raise
            if reconciling:
                return {"status": "outcome_unknown"}
            # Only a durable matching claim may enter reconciliation.
            # Never replay approval or execution after a lost response.
            try:
                turn, request = await begin()
            except Exception:
                return {"status": "outcome_unknown"}
            if "reconcile" not in request:
                return {"status": "outcome_unknown"}


def _result(data, failed=False):
    text = _wire(data)
    return types.CallToolResult(
        is_error=failed,
        content=[types.TextContent(type="text", text=text)],
        structured_content=json.loads(text),
    )


async def _preserve_null(ctx, call_next):
    result = await call_next(ctx)
    # MCP 2.x strips null fields during protocol projection. Our text block
    # contains JSON, so a string "null" is quoted and cannot match JSON null.
    if (
        ctx.method == "tools/call"
        and ctx.protocol_version in MODERN_PROTOCOL_VERSIONS
        and not result.get("isError")
        and result.get("content") == [{"type": "text", "text": "null"}]
    ):
        result.setdefault("structuredContent", None)
    return result


def create_mcp_server(
    name,
    *,
    tools,
    allowed_hosts,
    allowed_origins=(),
    version="",
    max_calls_per_second=None,
    max_result_bytes=1024 * 1024,
    page_size=None,
    context=None,
    operation=None,
    consume_approval=None,
    tool_metadata=None,
    **sdk_options,
):
    """Serve authorized tools at /mcp. Pass server info and non-tool callbacks directly to the MCP SDK's Server."""
    security = TransportSecuritySettings(allowed_hosts=allowed_hosts, allowed_origins=allowed_origins)
    if consume_approval is not None and (operation is not None or not callable(consume_approval)):
        raise ValueError("Choose a single approval handler")
    if max_calls_per_second is not None and (type(max_calls_per_second) is not int or max_calls_per_second < 1):
        raise ValueError("Expected a positive call limit")
    if type(max_result_bytes) is not int or max_result_bytes < 256:
        raise ValueError("Expected a result limit of at least 256 bytes")
    if page_size is not None and (type(page_size) is not int or page_size < 1):
        raise ValueError("Expected a positive page size")
    calls = deque()
    metadata = {}
    hints = {"destructiveHint", "idempotentHint", "openWorldHint"}
    for fn, item in (tool_metadata or {}).items():
        if not callable(fn) or set(item) - hints - {"icons", "_meta"}:
            raise ValueError("Expected MCP metadata keyed by a tool function")
        metadata[fn] = (
            {k: v for k, v in item.items() if k not in hints},
            {k: v for k, v in item.items() if k in hints},
        )

    contract_version = (version or "") if operation is not None or consume_approval is not None else None

    def bind(source):
        entries = tuple(source)
        operations = Operations(entries, version=contract_version)
        for fn in entries:
            if operations.handler(fn.__name__).enabled is None:
                raise ValueError(f"Declare enabled on MCP tool: {fn.__name__}")
        return operations

    fixed = None if callable(tools) else bind(tools)
    if fixed and metadata and metadata.keys() - {fixed.handler(name).fn for name in fixed.specs}:
        raise ValueError("Expected metadata for a registered tool")

    async def catalog(ctx, selected=None):
        # A list response never grants access. Resolve the host context on each call.
        entries = {}
        try:
            private = await _invoke(context, ctx.request) if context else None
            operations = fixed or bind(await _invoke(tools, ctx.request))
            async for key, spec in operations.mcp_specs(private, selected=selected):
                if not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", key):
                    raise ValueError("Invalid MCP tool name")
                if consume_approval is not None and spec["kind"] == "action" and not operations.handler(key).preview:
                    continue
                entries[key] = (operations, private, spec)
        except Exception:
            raise MCPError(types.INTERNAL_ERROR, "Tool catalog unavailable") from None
        return entries

    async def list_tools(ctx, params):
        offered = []
        for key, (operations, _, spec) in (await catalog(ctx)).items():
            fields = tool_fields(operations, key)
            output = fields["outputSchema"] if spec["kind"] != "action" else _ACTION_OUTPUT
            public, annotations = metadata.get(operations.handler(key).fn, ({}, {}))
            offered.append(
                types.Tool(
                    name=fields["name"],
                    title=fields.get("title"),
                    description=fields["description"],
                    input_schema=fields["inputSchema"],
                    output_schema=_output_schema(ctx, output, _wrap_page(operations, key)),
                    **public,
                    annotations=types.ToolAnnotations(**fields["annotations"], **annotations),
                )
            )
        cursor = getattr(params, "cursor", None)
        if page_size is None:
            if cursor is not None:
                raise MCPError(types.INVALID_PARAMS, "Invalid cursor")
            return types.ListToolsResult(tools=offered)
        start = 0
        if cursor is not None:
            if not re.fullmatch(r"[1-9][0-9]{0,15}", cursor) or int(cursor) >= len(offered) or int(cursor) % page_size:
                raise MCPError(types.INVALID_PARAMS, "Invalid cursor")
            start = int(cursor)
        end = start + page_size
        return types.ListToolsResult(tools=offered[start:end], next_cursor=str(end) if end < len(offered) else None)

    async def call_tool(ctx, params):
        entry = (await catalog(ctx, params.name)).get(params.name)
        if entry is None:
            raise MCPError(types.INVALID_PARAMS, "Unknown tool")
        if max_calls_per_second is not None:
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
                if consume_approval is not None:
                    op, journal = str(uuid.uuid4()), _Approval(consume_approval, ctx.request)
                else:
                    op, journal = await _invoke(operation, ctx.request, params.name, json.loads(_wire(args)))
                data = await _direct(operations, params.name, args, private, op, journal)
                status = data["status"]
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
                failed = status not in ("completed", "confirmation_required")
            elif spec["kind"] == "proposal":
                await operations.require(params.name, private)
                data = {"status": "proposed"}
            else:
                data = await operations.read(params.name, args, private)
            if ctx.protocol_version not in MODERN_PROTOCOL_VERSIONS and (
                not isinstance(data, dict) or _wrap_page(operations, params.name)
            ):
                data = {"result": data}
            result = _result(data, failed)
            if len(result.model_dump_json(by_alias=True, exclude_unset=True).encode()) > max_result_bytes:
                if spec["kind"] == "action" and data["status"] == "completed":
                    return _result({"status": "completed", "outputOmitted": True})
                return _error("Result too large")
            return result
        except Exception:
            return _error("Tool failed")

    # Explicit keywords prevent extensions from replacing authorized tool dispatch.
    # No Python parameter maps to a transport header.
    server = Server(
        name,
        version=version,
        on_list_tools=list_tools,
        on_call_tool=call_tool,
        get_tool_input_schema=lambda name: {},
        **sdk_options,
    )
    server.middleware.append(_preserve_null)
    return server.streamable_http_app(stateless_http=True, json_response=True, transport_security=security)
