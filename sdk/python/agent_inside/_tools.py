"""Typed operations shared by chat and direct MCP requests."""

import hashlib
import inspect
import json
from copy import copy, deepcopy
from enum import StrEnum
from typing import Callable, NamedTuple, get_args, get_type_hints

from ._contracts import _COMPLETED_ACTION
from ._schema import _matches, _object, _schema
from ._turn import Turn, chat_previews, page_contract, page_result
from ._utils import _invoke, _optional_keyword, _wire

_PAGE = json.loads(page_contract())


class _AccessRevoked(PermissionError):
    pass


class _Handler(NamedTuple):
    fn: Callable
    kind: str = "read"
    enabled: bool | Callable | None = None
    title: str | None = None
    project: Callable | None = None
    paginate: bool = False
    preview: Callable | None = None
    preview_in_chat: bool = False
    reconcile: Callable | None = None


def _bind(fn):
    definition = getattr(fn, "__agent_tool__", None)
    # Preserve the instance on bound methods.
    return definition._replace(fn=fn) if definition else _Handler(fn)


def _describe(handler, description):
    fn, kind, project, paginate = handler.fn, handler.kind, handler.project, handler.paginate
    hints = get_type_hints(fn)
    fields, required = {}, []
    parameters = dict(inspect.signature(fn).parameters)
    if "context" in parameters and parameters["context"].kind == inspect.Parameter.KEYWORD_ONLY:
        parameters.pop("context")
    if kind == "action":
        key = parameters.pop("idempotency_key", None)
        if key is not None and key.kind != key.KEYWORD_ONLY:
            raise TypeError(f"{fn.__name__} must accept idempotency_key as keyword-only")
        version = parameters.pop("expected_version", None)
        if version is None or version.kind != version.KEYWORD_ONLY:
            raise TypeError(f"{fn.__name__} must accept keyword-only expected_version")
    for name, param in parameters.items():
        hint = hints.get(name)
        if param.kind not in (param.POSITIONAL_OR_KEYWORD, param.KEYWORD_ONLY):
            raise TypeError(f"{fn.__name__}.{name} must be a keyword")
        if param.default is param.empty:
            required.append(name)
        elif param.default is not None or type(None) not in get_args(hint):
            raise TypeError(f"{fn.__name__}.{name} only supports a nullable None default")
        fields[name] = _schema(hint)
    spec = {"kind": kind, "description": description, "parameters": _object(fields, required)}
    if kind == "read":
        if project is not None:
            hints = get_type_hints(project)
        if paginate:
            if "cursor" in fields:
                raise TypeError("Use either a native cursor or automatic pagination")
            fields["cursor"] = deepcopy(_PAGE["cursor"])
    if kind == "read" and "return" in hints:
        spec["outputSchema"] = _schema(hints["return"], result=fn.__name__)
    return spec


def _context_args(fn, context):
    return _optional_keyword(fn, "context", context)


def _page(value, cursor):
    source = _wire(value)
    raw = source.encode()
    if not cursor and len(raw) <= _PAGE["resultBytes"]:
        return value
    version = hashlib.sha256(raw).hexdigest()
    return json.loads(page_result(source, version, cursor))


class ToolKind(StrEnum):
    """Choose a read, an approved write, or a draft returned without execution."""

    READ = "read"
    ACTION = "action"
    PROPOSAL = "proposal"


_UNSET = object()


def tool(
    *,
    kind: ToolKind | None = None,
    enabled=_UNSET,
    title=None,
    preview=None,
    preview_in_chat=None,
    reconcile=None,
    to_model_output=None,
    paginate=False,
):
    """Infer an action from preview, otherwise a read. Declare other writes with ToolKind.ACTION. Set preview_in_chat=quote to offer quotes under the same access check.

    Chat allows omitted enabled. MCP requires an explicit boolean or predicate. None is invalid."""
    if preview_in_chat is not None:
        if preview is not None or not callable(preview_in_chat):
            raise TypeError("Provide either preview or preview_in_chat as a function")
        preview = preview_in_chat
    if kind is None:
        kind = ToolKind.ACTION if preview is not None else ToolKind.READ
    else:
        kind = ToolKind(kind)
    if title is not None and (not isinstance(title, str) or not title.strip()):
        raise ValueError("Expected a nonempty title")
    if reconcile is not None and (kind != ToolKind.ACTION or not callable(reconcile)):
        raise TypeError("Only actions accept a reconciliation callback")
    if kind != ToolKind.ACTION and preview is not None:
        raise TypeError("Only actions support preview")
    if type(paginate) is not bool or (paginate and kind != ToolKind.READ):
        raise TypeError("Only reads support pagination")
    if to_model_output is not None and (not callable(to_model_output) or kind == ToolKind.PROPOSAL):
        raise TypeError("Invalid projection")
    if preview is not None and not callable(preview):
        raise TypeError("Invalid preview")

    if enabled is _UNSET:
        enabled = None
    elif type(enabled) is not bool and not callable(enabled):
        raise TypeError("Expected enabled to be a boolean or predicate")

    def decorate(fn):
        previous = getattr(fn, "__agent_tool__", None)
        if previous and previous.kind != kind.value:
            raise TypeError("Choose one tool role per function")
        fn.__agent_tool__ = _Handler(
            fn, kind.value, enabled, title, to_model_output, paginate, preview, preview_in_chat is not None, reconcile
        )
        return fn

    return decorate


class Operations:
    def __init__(self, tools):
        self.version = None
        self._enabled = {}
        self._chat_previews = {}
        self._handlers = {}
        self.specs = {}
        catalog = []
        entries = [(_bind(fn), inspect.getdoc(fn) or "") for fn in tools]
        pairs = {}
        if any(item.preview_in_chat for item, _ in entries):
            facts = [[item.fn.__name__, text if item.preview_in_chat else None] for item, text in entries]
            generated = json.loads(chat_previews(_wire(facts)))
            if isinstance(generated, str):
                raise ValueError(f"Duplicate tool: {generated}")
            pairs = {pair["action"]: pair for pair in generated}
        for bound, description in entries:
            name = bound.fn.__name__
            if name in self._handlers:
                raise ValueError(f"Duplicate tool: {name}")
            self._enabled[name] = (bound.enabled,)
            tool = _describe(bound, description)
            preview = bound.preview
            if preview is not None:
                bound_preview = _bind(preview)
                if bound_preview.kind != "read":
                    raise TypeError("A preview must be a read")
                # The action owns the input schema. The preview only needs
                # to accept those same arguments, including explicit defaults.
                inspect.signature(preview).bind(**tool["parameters"]["properties"], **_context_args(preview, None))
                self._enabled[name] = (bound.enabled, bound_preview.enabled)
            if bound.preview_in_chat:
                pair = pairs[name]
                key = pair["read"]
                self._chat_previews[key] = pair
                self._enabled[key] = self._enabled[name]
                if bound_preview.paginate:
                    raise TypeError("A public preview cannot use paginate")
                if bound_preview.project is not None:
                    raise TypeError("A public preview cannot use to_model_output")
                self._handlers[key] = bound_preview
                self.specs[key] = {
                    "kind": "read",
                    "parameters": tool["parameters"],
                    "description": pair["description"],
                }
                catalog.append({"name": key, "kind": "read", "parameters": tool["parameters"]})
            self.specs[name] = tool
            self._handlers[name] = bound
            entry = {"name": name, "kind": bound.kind, "parameters": tool["parameters"]}
            catalog.append(entry)
        self.has_actions = any(item["kind"] == "action" for item in catalog)
        self.catalog = {item["name"]: item for item in catalog}

    def with_version(self, version):
        if not isinstance(version, str) or not version.strip():
            raise ValueError("Expected a nonempty contract version")
        bound = copy(self)
        bound.version = version
        bound.catalog = {
            name: {**entry, "contractVersion": version} if entry["kind"] == "action" else entry
            for name, entry in self.catalog.items()
        }
        return bound

    async def available(self, context, *, writes, selected=None, mcp=False):
        for name, entry in self.catalog.items():
            if (mcp and name in self._chat_previews) or (selected is not None and name != selected):
                continue
            if entry["kind"] == "action" and not writes:
                continue
            if await self.allowed(name, context):
                yield entry

    async def mcp_specs(self, context, *, selected=None):
        async for entry in self.available(context, writes=self.version is not None, selected=selected, mcp=True):
            name = entry["name"]
            yield name, self.specs[name]

    def chat_specs(self, names):
        offered = {name: self.specs[name].copy() for name in names}
        for key, pair in self._chat_previews.items():
            action = pair["action"]
            if key in offered and action in offered:
                offered[key]["description"] = pair["pairedRead"]
                offered[action]["description"] = pair["pairedAction"]
        return offered

    def handler(self, name):
        return self._handlers[name]

    def arguments(self, name, args):
        # Only function parameters have defaults. Omitted TypedDict keys stay absent.
        fields = self.specs[name]["parameters"]
        values = args.copy()
        for key in fields["properties"].keys() - set(fields["required"]):
            values.setdefault(key, None)
        return values

    async def allowed(self, name, context):
        for check in self._enabled.get(name, (False,)):
            if check is None:
                continue
            allowed = check if type(check) is bool else await _invoke(check, context)
            if allowed is not True:
                return False
        return True

    async def require(self, name, context):
        if not await self.allowed(name, context):
            raise _AccessRevoked("Tool unavailable")

    async def read(self, name, args, context):
        await self.require(name, context)
        handler = self._handlers[name]
        fn, project, paginate = handler.fn, handler.project, handler.paginate
        if paginate:
            args = args.copy()
            cursor = args.pop("cursor", None)
            if cursor is not None and len(cursor) > _PAGE["cursor"]["maxLength"]:
                raise ValueError("Invalid cursor")
        value = await _invoke(fn, **args, **_context_args(fn, context))
        if project is not None:
            value = await _invoke(project, value, **_context_args(project, context))
        schema = self.specs[name].get("outputSchema")
        if schema and not _matches(schema, value):
            raise ValueError("Invalid read result")
        if name in self._chat_previews:
            return json.loads(Turn.public_preview(_wire(value)))
        return _page(value, cursor) if paginate else value

    async def action_step(self, request, journal, context, before_execute=None, *, operation):
        if "preview" in request:
            call = request["preview"]
            name = call["name"]
            await self.require(name, context)
            fn = self._handlers[name].preview
            if fn:
                return await _invoke(fn, **call["args"], **_context_args(fn, context))
            return await _invoke(journal.preview, name, call["args"])
        if "approve" in request:
            await self.require(request["approve"]["name"], context)
            approve = journal.approve
            return await _invoke(approve, request["pending"], **_context_args(approve, context))
        if "claim" in request:
            claim = request["claim"]
            await self.require(claim["call"]["name"], context)
            return await _invoke(journal.claim, claim)
        if "reconcile" in request:
            name = request["reconcile"]["name"]
            await self.require(name, context)
            lookup = self._handlers[name].reconcile
            if lookup is not None:
                receipt = await _invoke(lookup, idempotency_key=operation, **_context_args(lookup, context))
            else:
                receipt = await _invoke(journal.reconcile, request["reconcile"])
            if isinstance(receipt, str):
                receipt = {"status": receipt}
            if isinstance(receipt, dict) and receipt.get("status") == "completed":
                # Only explicit receipt data goes through the application's public projection.
                text = (
                    await self._public_receipt(name, receipt["text"], context)
                    if "text" in receipt
                    else _COMPLETED_ACTION
                )
                receipt = {"status": "completed", "text": text}
            await self.require(name, context)
            return receipt
        (call,) = request["execute"]
        name = call["name"]
        await self.require(name, context)
        fn = self._handlers[name].fn
        private = _context_args(fn, context)
        if not isinstance(operation, str) or not operation.strip() or not request["expectedVersion"]:
            raise ValueError("Missing approved operation ID or revision")
        private.update(_optional_keyword(fn, "idempotency_key", operation))
        private["expected_version"] = request["expectedVersion"]
        if before_execute is not None:
            before_execute()
        result = await _invoke(fn, **call["args"], **private)
        if result == {"status": "version_conflict"}:
            return result
        return [await self._public_receipt(name, result, context)]

    async def _public_receipt(self, name, result, context):
        project = self._handlers[name].project
        if project is not None:
            result = await _invoke(project, result, **_context_args(project, context))
            if not isinstance(result, str):
                raise TypeError("Expected a public receipt string")
        return result
