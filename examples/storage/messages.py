"""Map the SQL examples' active IDs and notes to the same thread used by the SDK."""

import json

from agent_inside import Thread


def restore(row, messages) -> Thread:
    state, version, _, notes = row
    thread: Thread = dict(
        state=state,
        version=version,
        messages=[dict(message_id=i, role=role, content=text) for i, role, text in messages],
        last_saved_message_id=messages[-1][0] if messages else 0,
    )
    if notes:
        c = json.loads(notes)
        thread["compression"] = {"message_id": c["messageId"], "data": c["data"]}
    return thread


def metadata(thread: Thread):
    ids = json.dumps([m["message_id"] for m in thread["messages"]])
    c = thread.get("compression")
    notes = json.dumps({"messageId": c["message_id"], "data": c["data"]}) if c else None
    return thread["state"], ids, notes


def additions(scope, key, thread: Thread):
    return [
        (scope, key, m["message_id"], m["role"], m["content"])
        for m in thread["messages"]
        if m["message_id"] > thread["last_saved_message_id"]
    ]
