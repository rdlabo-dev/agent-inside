"""Map the SQL examples' original messages and notes to the same thread used by the SDK."""

import json

from agent_inside import Message, Thread


def restore(row, messages) -> Thread:
    state, version, notes = row
    thread: Thread = dict(
        state=state,
        version=version,
        messages=[dict(message_id=i, role=role, content=text) for i, role, text in messages],
    )
    if notes is not None:
        decoded = decode_notes(notes)
        if decoded is not None:
            thread["compression"] = decoded
    return thread


def _reject_constant(value):
    raise ValueError("Invalid JSON constant")


def decode_notes(raw):
    try:
        value = json.loads(raw, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        return None
    if type(value) is not dict or "message_id" in value:
        return None
    if "messageId" in value:
        value["message_id"] = value.pop("messageId")
    return value


def metadata(thread: Thread):
    compression = thread.get("compression")
    notes = None
    if isinstance(compression, dict):
        wire = dict(compression)
        if "message_id" in wire and "messageId" not in wire:
            wire["messageId"] = wire.pop("message_id")
        try:
            notes = json.dumps(wire, allow_nan=False, separators=(",", ":"))
        except (TypeError, ValueError, RecursionError):
            notes = None
    return thread["state"], notes


def additions(key, version, added: list[Message]):
    return [(key, m["message_id"], m["role"], m["content"], version) for m in added]
