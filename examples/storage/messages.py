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
        match json.loads(notes):
            case {"messageId": through, "summary": summary, "goals": goals}:
                thread["compression"] = {"message_id": through, "summary": summary, "goals": goals}
    return thread


def metadata(thread: Thread):
    c = thread.get("compression")
    notes = json.dumps({"messageId": c["message_id"], "summary": c["summary"], "goals": c["goals"]}) if c else None
    return thread["state"], notes


def additions(user_id, key, version, added: list[Message]):
    return [(user_id, key, m["message_id"], m["role"], m["content"], version) for m in added]
