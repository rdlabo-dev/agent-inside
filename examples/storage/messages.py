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
    if notes:
        compression = json.loads(notes)
        if isinstance(compression, dict) and all(key in compression for key in ("messageId", "summary", "goals")):
            thread["compression"] = {key: value for key, value in compression.items() if key != "messageId"}
            thread["compression"]["message_id"] = compression["messageId"]
    return thread


def metadata(thread: Thread):
    c = thread.get("compression")
    if isinstance(c, dict) and "message_id" in c:
        notes = {key: value for key, value in c.items() if key != "message_id"}
        notes["messageId"] = c["message_id"]
        notes = json.dumps(notes)
    else:
        notes = None
    return thread["state"], notes


def additions(key, version, added: list[Message]):
    return [(key, m["message_id"], m["role"], m["content"], version) for m in added]
