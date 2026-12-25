"""Map the SQL examples' original messages and notes to the same thread used by the SDK."""

import json

from agent_inside import Message, Thread


def _current_notes(compression) -> bool:
    if "version" not in compression:
        return True
    version = compression["version"]
    return type(version) is int and version == 1


def restore(row, messages) -> Thread:
    state, version, notes = row
    thread: Thread = dict(
        state=state,
        version=version,
        messages=[dict(message_id=i, role=role, content=text) for i, role, text in messages],
    )
    if notes is not None:
        thread["compression"] = notes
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
