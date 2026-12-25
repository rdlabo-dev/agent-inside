"""Map the SQL examples' original messages and notes to the same thread used by the SDK."""

import json

from agent_inside import Message, Thread


def _current_notes(compression) -> bool:
    if "version" not in compression:
        return True
    version = compression["version"]
    return type(version) is int and version == 1


def _public_notes(value):
    if isinstance(value, dict) and _current_notes(value) and "messageId" in value and "message_id" not in value:
        value = dict(value)
        value["message_id"] = value.pop("messageId")
    return value


def decode_notes(value, *, json_column=False):
    if not json_column:
        return value
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (TypeError, ValueError):
            return value
        if isinstance(value, str):
            return value
    return _public_notes(value)


def restore(row, messages, *, json_column=False) -> Thread:
    state, version, notes = row
    thread: Thread = dict(
        state=state,
        version=version,
        messages=[dict(message_id=i, role=role, content=text) for i, role, text in messages],
    )
    if notes is not None:
        thread["compression"] = decode_notes(notes, json_column=json_column)
    return thread


def metadata(thread: Thread, *, json_column=False):
    c = thread.get("compression")
    notes = None
    if isinstance(c, dict):
        notes = dict(c)
        if _current_notes(c) and "message_id" in c and "messageId" not in c:
            del notes["message_id"]
            notes["messageId"] = c["message_id"]
    elif isinstance(c, str):
        notes = c
    if isinstance(notes, dict):
        notes = json.dumps(notes, separators=(",", ":"))
    elif isinstance(notes, str) and json_column:
        notes = json.dumps(notes, separators=(",", ":"))
    return thread["state"], notes


def additions(key, version, added: list[Message]):
    return [(key, m["message_id"], m["role"], m["content"], version) for m in added]
