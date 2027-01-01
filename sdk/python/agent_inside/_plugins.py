"""Prepare one ordinary generation without changing the saved turn."""

import asyncio
import json
import math
from collections.abc import Sequence
from copy import deepcopy
from inspect import iscoroutine

from ._callbacks import _AnnotatedRead
from ._limits import compact_json
from ._types import (
    BeforeGenerateInput,
    PluginRead,
    PluginTool,
)


def bind_plugins(plugins):
    if not isinstance(plugins, Sequence) or isinstance(plugins, (str, bytes, bytearray)):
        raise TypeError("Expected a sequence of plugins")
    if not plugins:
        return ()
    from ._turn import Turn

    ids, callbacks = [], []
    remaining = Turn.body_limit()
    for plugin in plugins:
        try:
            name, callback = plugin.id, plugin.hooks.before_generate
        except Exception as error:
            raise TypeError("Expected a plugin with id and hooks") from error
        if type(name) is not str or len(name) >= remaining:
            raise TypeError("Invalid plugin ID")
        remaining -= len(name) + 1
        ids.append(name)
        if callback is not None:
            if not callable(callback):
                raise TypeError("Invalid hook")
            callbacks.append(callback)
    if not Turn.valid_plugins(json.dumps(ids, separators=(",", ":"))):
        raise TypeError("Invalid or duplicate plugin ID")
    return tuple(callbacks)


def _bounded_json(value, limit):
    """Check plain JSON and cap work before allocating an encoded copy."""
    remaining = limit

    def visit(item, depth):
        nonlocal remaining
        remaining -= 1
        if depth > 35 or remaining < 0:
            raise ValueError
        if type(item) is str:
            remaining -= len(item)
        elif type(item) in (list, dict):
            if len(item) > remaining:
                raise ValueError
            if type(item) is list:
                for entry in item:
                    visit(entry, depth + 1)
            else:
                for key, entry in item.items():
                    if type(key) is not str:
                        raise ValueError
                    remaining -= len(key) + 2
                    visit(entry, depth + 1)
        elif type(item) is int:
            if not -(2**63) <= item < 2**64:
                raise ValueError
        elif type(item) is float:
            if not math.isfinite(item):
                raise ValueError
        elif item is not None and type(item) is not bool:
            raise ValueError

    visit(value, 0)
    if remaining < 0:
        raise ValueError
    text = compact_json(value)
    if len(text.encode()) > limit:
        raise ValueError
    return text


def _wire(value, limit):
    """Translate only SDK fields. Keep tool data and embedded dictionary keys intact."""
    if type(value) is not dict or not 0 < len(value) <= 5:
        raise ValueError
    reply = {}
    for key, item in value.items():
        if type(key) is not str or key not in ("active_tools", "context", "notes", "answer", "replacements"):
            raise ValueError
        if key in ("active_tools", "notes", "replacements") and type(item) is tuple:
            if len(item) > limit:
                raise ValueError
            item = list(item)
        if key in ("notes", "replacements"):
            if type(item) is not list or len(item) > limit // 20:
                raise ValueError
            entries = []
            for entry in item:
                if type(entry) is not dict or len(entry) != 2 or any(type(k) is not str for k in entry):
                    raise ValueError
                index = entry["read_index"]
                if type(index) is not int:
                    raise ValueError
                field = "text" if key == "notes" else "result"
                entries.append({"readIndex": index, field: entry[field]})
            item = entries
        reply["activeTools" if key == "active_tools" else key] = item
    return _bounded_json(reply, limit), reply.keys()


def _reply(value, limit):
    if value is None:
        return None
    if iscoroutine(value):
        value.close()
        return None
    try:
        return _wire(value, limit)
    except Exception:
        return None


class _Access:
    """Each invocation owns fresh accessors. Retaining one keeps no source alive."""

    def __init__(self, check, source):
        self.check = check
        self.source = source
        self.cache = None

    def read(self):
        if self.check is None:
            raise RuntimeError("This accessor expired with its hook")
        self.check()
        if self.cache is None:
            self.cache = self.source()
            self.check()
        return self.cache

    def close(self):
        self.source = self.cache = self.check = None


def _tool(name, spec):
    return PluginTool(name, spec["description"], spec["inputSchema"], spec.get("outputSchema"))


class TurnHooks:
    """Bound callbacks shared by one ordinary turn. The runtime owns every merge."""

    def __init__(self, callbacks, turn, question, has_access, refresh):
        self.callbacks = callbacks
        self.turn = turn
        self.question = str.__str__(question)
        self.has_access = has_access
        self.task = asyncio.current_task()
        self.cancelling = self.task.cancelling()
        self.refresh = refresh
        self.denied = None
        self.step = -1
        self.read_specs = []
        self.fresh = False

    def check(self):
        # A callback cannot swallow an authorization failure observed by an accessor.
        if self.task.cancelling() > self.cancelling:
            raise asyncio.CancelledError
        if self.denied is not None:
            raise self.denied
        try:
            if not self.has_access():
                raise PermissionError("Access denied")
        except Exception as error:
            self.denied = error
            raise

    def _eligible(self):
        if self.rows is not None:
            return self.rows
        self.rows = ()
        current = tuple(row for row in self.cmd["history"] if "call" in row)
        if current and len(current) == len(self.read_specs):
            schemas = {}
            try:
                for row in current:
                    name = row["call"]["name"]
                    if name not in schemas:
                        schema = self.refresh(name) if self.answer_only else self.specs[name]["outputSchema"]
                        schemas[name] = compact_json(schema)
                if self.turn.reads_match(compact_json(schemas)):
                    self.rows = current
            except Exception:
                # An optional schema refresh cannot block an otherwise valid answer.
                pass
        return self.rows

    def _reads(self):
        if not (rows := self._eligible()):
            return ()
        tools, result = {}, []
        for row, spec in zip(rows, self.read_specs, strict=True):
            # Repeated calls can carry different definitions of the same tool.
            key = id(spec)
            call = row["call"]
            if key not in tools:
                tools[key] = _tool(call["name"], deepcopy(spec))
            result.append(PluginRead(tools[key], deepcopy(call["args"]), deepcopy(row["result"])))
        return tuple(result)

    def before_generate(self, cmd, tools):
        self.direct = False
        self.step += 1
        self.cmd = cmd
        self.specs = tools
        self.answer_only = bool(cmd.get("answerOnly"))
        self.rows = None
        replies, fields = [], set()
        limit = self.turn.body_limit()
        definitions = compact_json(tools)
        for callback in self.callbacks:
            self.check()
            access = _Access(self.check, self._reads)
            try:
                catalog = tuple(_tool(name, spec) for name, spec in json.loads(definitions).items())
                value = callback(BeforeGenerateInput(self.question, self.step, catalog, access.read, self.answer_only))
                access.close()
                reply = _reply(value, limit)
                if reply:
                    raw, keys = reply
                    replies.append(raw)
                    fields.update(keys)
            except Exception:
                # Isolate an optional hook failure. Host failures survive through check().
                pass
            finally:
                access.close()
                self.check()
        fresh, self.fresh = self.fresh, False
        if not replies:
            return {}
        count = len(self._eligible()) if fields.intersection(("notes", "answer", "replacements")) else 0
        names = compact_json(list(tools)) if "activeTools" in fields else "[]"
        merged = self.turn.plugin_changes(names, count, "[" + ",".join(replies) + "]")
        self.check()
        changes = json.loads(merged) if merged else {}
        if not fresh:
            changes.pop("answer", None)
        return changes


def narrow(kwargs, visible, changes):
    active = changes.get("activeTools")
    if active is not None and len(active) < len(visible):
        # Response validation must use exactly the set offered to the model.
        kwargs["tools"] = {name: kwargs["tools"][name] for name in active}
        for name in visible.keys() - kwargs["tools"].keys():
            del visible[name]


def model_history(rows, changes, adapted):
    """Prefer a projected view without optional text before dropping a projection."""
    notes = changes.get("notes")
    projections = changes.get("replacements")
    if not notes and not projections:
        return rows, None, rows
    view = rows.copy() if projections else rows
    annotated = rows.copy() if notes else view
    index = 0
    for position, row in enumerate(rows):
        if "call" not in row:
            continue
        key = str(index)
        index += 1
        if projections and key in projections:
            view[position] = annotated[position] = dict(row, result=projections[key])
        if notes and key in notes:
            text = compact_json(view[position]["result"]) + "\n" + notes[key]
            annotated[position] = dict(row, result=_AnnotatedRead(text) if adapted else text)
    return view, rows if projections else None, annotated
