"""Map the SQL examples' original messages and notes to the same thread used by the SDK."""

import json

from agent_inside import Message, Thread


def _current_notes(compression) -> bool:
    if "version" not in compression:
        return True
    version = compression["version"]
    return type(version) is int and version == 1


def _portable_integer(text):
    digits = text.lstrip("-").lstrip("0") or "0"
    if len(digits) > 16 or (len(digits) == 16 and digits > "9007199254740991"):
        raise ValueError("compression number is outside the portable integer range")
    return int(text)


def _reject_fraction(text):
    raise ValueError("compression fractions remain opaque")


def decode_notes(value):
    if not isinstance(value, str):
        return value
    try:
        notes = json.loads(value, parse_int=_portable_integer, parse_float=_reject_fraction)
    except (TypeError, ValueError, RecursionError):
        return value
    if not isinstance(notes, dict):
        return value
    if "version" in notes and (type(notes["version"]) is not int or notes["version"] != 1):
        return value
    if (
        type(notes.get("messageId")) is not int
        or not isinstance(notes.get("summary"), str)
        or not isinstance(notes.get("goals"), list)
    ):
        return value
    if "messageId" in notes and "message_id" not in notes:
        notes = dict(notes)
        notes["message_id"] = notes.pop("messageId")
    return notes


def restore(row, messages) -> Thread:
    state, version, notes = row
    thread: Thread = dict(
        state=state,
        version=version,
        messages=[dict(message_id=i, role=role, content=text) for i, role, text in messages],
    )
    if notes is not None:
        thread["compression"] = decode_notes(notes)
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
