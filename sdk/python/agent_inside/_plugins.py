import json
from collections.abc import Sequence
from copy import deepcopy
from inspect import iscoroutine

from ._callbacks import _AnnotatedRead
from ._limits import compact_json
from ._types import BeforeGenerateInput, PluginRead, PluginTool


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
        if type(name) is not str or len(name) >= remaining or callback is not None and not callable(callback):
            raise TypeError("Invalid plugin ID or hook")
        remaining -= len(name) + 1
        ids.append(name)
        if callback is not None:
            callbacks.append(callback)
    if not Turn.valid_plugins(json.dumps(ids, separators=(",", ":"))):
        raise TypeError("Invalid or duplicate plugin ID")
    return tuple(callbacks)


def _proposal(value, limit):
    """Copy bounded primitives only. The shared runtime validates and merges each whole proposal."""
    if iscoroutine(value):
        value.close()
        return None
    keys = ("active_tools", "context", "notes")
    if type(value) is not dict or not 0 < len(value) <= len(keys):
        return None
    if any(type(key) is not str or key not in keys for key in value):
        return None

    remaining = limit

    def string(text):
        nonlocal remaining
        if type(text) is not str:
            raise ValueError
        remaining -= len(text) + 1
        if remaining < 0:
            raise ValueError
        return text

    proposal = {}
    if "context" in value:
        proposal["context"] = string(value["context"])
    if "active_tools" in value:
        names = value["active_tools"]
        if type(names) not in (list, tuple):
            return None
        proposal["activeTools"] = [string(name) for name in names]
    if "notes" in value:
        notes = value["notes"]
        if type(notes) not in (list, tuple) or len(notes) > limit // len('{"readIndex":0,"text":""}'):
            return None
        proposal["notes"] = []
        for note in notes:
            if type(note) is not dict or len(note) != 2 or any(type(key) is not str for key in note):
                return None
            index = note["read_index"]
            if type(index) is not int or index.bit_length() > 53:
                return None
            proposal["notes"].append({"readIndex": index, "text": string(note["text"])})
    raw = compact_json(proposal)
    return raw if len(raw.encode()) <= limit else None


def _tool(name, spec):
    return PluginTool(name, spec["description"], spec["inputSchema"], spec.get("outputSchema"))


def _invoke(callback, question, step, definitions, source, answer_only, check_access):
    # Each callback owns a detached copy. Retaining get_reads cannot extend its lifetime.
    cached = None

    def get_reads():
        nonlocal cached
        if source is None:
            raise RuntimeError("get_reads is only available during before_generate")
        check_access()
        if cached is None:
            cached = source()
            check_access()
        return cached

    try:
        tools = tuple(_tool(name, spec) for name, spec in json.loads(definitions).items())
        return callback(BeforeGenerateInput(question, step, tools, get_reads, answer_only))
    finally:
        cached = source = check_access = None


def before_generate(callbacks, turn, question, step, cmd, specs, read_specs, refresh, has_access):
    """Use current declarations for selection and the executed call's declaration for each result."""
    answer_only = bool(cmd.get("answerOnly"))
    definitions = compact_json(specs)
    question = str.__str__(question)
    rows = None
    encoded = {}
    denied = None

    def check_access():
        nonlocal denied
        # A callback cannot swallow a host authorization failure from get_reads().
        if denied is not None:
            raise denied
        try:
            if not has_access():
                raise PermissionError("Access denied")
        except Exception as error:
            denied = error
            raise

    def eligible():
        nonlocal rows
        if rows is not None:
            return rows
        rows = ()
        fresh = tuple(row for row in cmd["history"] if "call" in row)
        if not fresh or len(fresh) != len(read_specs):
            return rows
        schemas = {}
        try:
            for row in fresh:
                name = row["call"]["name"]
                if name not in schemas:
                    schemas[name] = compact_json(refresh(name) if answer_only else specs[name]["outputSchema"])
            if turn.reads_match(compact_json(schemas)):
                rows = fresh
        except Exception:
            # Optional schema refresh cannot block an otherwise valid final answer.
            pass
        return rows

    def source():
        if not (entries := eligible()):
            return ()
        # Share only the encoded definition across hooks. Each hook gets its own
        # objects, and a later call to the same tool can have a different schema.
        tools, items = {}, []
        for row, spec in zip(entries, read_specs, strict=True):
            call = row["call"]
            key = id(spec)
            if key not in tools:
                if key not in encoded:
                    encoded[key] = compact_json(spec)
                tools[key] = _tool(call["name"], json.loads(encoded[key]))
            items.append(PluginRead(tools[key], deepcopy(call["args"]), deepcopy(row["result"])))
        return tuple(items)

    replies = []
    check_access()
    for callback in callbacks:
        try:
            result = _invoke(callback, question, step, definitions, source, answer_only, check_access)
            if result is not None and (proposal := _proposal(result, turn.body_limit())):
                if result.get("notes"):
                    eligible()
                replies.append(proposal)
        except Exception:
            pass
        check_access()
    if not replies:
        return None
    changes = turn.plugin_changes(compact_json(list(specs)), len(rows or ()), "[" + ",".join(replies) + "]")
    return json.loads(changes) if changes else None


def annotated_history(history, notes, adapted):
    updated = history.copy()
    index = 0
    for position, row in enumerate(history):
        if "call" in row:
            if note := notes.get(str(index)):
                text = compact_json(row["result"]) + "\n" + note
                updated[position] = dict(row, result=_AnnotatedRead(text) if adapted else text)
            index += 1
    return updated
