"""Map the SQL examples' active IDs and notes to the same thread used by the SDK."""

import json

from agent_inside import Message, Thread


def restore(row, messages) -> Thread:
    state, version, _, notes = row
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
    ids = json.dumps([m["message_id"] for m in thread["messages"]])
    c = thread.get("compression")
    notes = json.dumps({"messageId": c["message_id"], "summary": c["summary"], "goals": c["goals"]}) if c else None
    return thread["state"], ids, notes


def additions(scope, key, added: list[Message]):
    return [(scope, key, m["message_id"], m["role"], m["content"]) for m in added]
