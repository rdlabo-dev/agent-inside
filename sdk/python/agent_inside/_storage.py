import json
from copy import deepcopy

from ._types import Message, Thread, ThreadStorage


def _tools(message, src, dst):
    if "tools" not in message:
        return {}
    items = message["tools"]
    if not isinstance(items, list) or not all(isinstance(t, dict) for t in items):
        return {"tools": []}
    return {"tools": [{(dst if key == src else key): val for key, val in t.items()} for t in items]}


def _messages(messages, src_id, dst_id, src_tool, dst_tool):
    # Leave malformed rows incomplete so the runtime reports thread_conflict.
    if not isinstance(messages, list):
        return messages
    keys = ((src_id, dst_id), ("role", "role"), ("content", "content"))
    return [
        {**{dst: m[src] for src, dst in keys if src in m}, **_tools(m, src_tool, dst_tool)}
        if isinstance(m, dict)
        else {}
        for m in messages
    ]


def to_wire(thread: Thread):
    row = {
        "version": thread["version"],
        "state": thread["state"],
        "messages": _messages(thread.get("messages"), "message_id", "messageId", "tool_id", "toolId"),
    }
    if compression := thread.get("compression"):
        if isinstance(compression, dict):
            row["compression"] = dict(compression)
            if "message_id" in compression and "messageId" not in compression:
                del row["compression"]["message_id"]
                row["compression"]["messageId"] = compression["message_id"]
    return row


def from_wire(row) -> Thread:
    thread: Thread = {
        "version": row["version"],
        "state": row["state"],
        "messages": _messages(row.get("messages"), "messageId", "message_id", "toolId", "tool_id"),
    }
    compression = row.get("compression")
    if isinstance(compression, dict) and "messageId" in compression and "message_id" not in compression:
        notes = dict(compression)
        notes["message_id"] = notes.pop("messageId")
        thread["compression"] = notes
    return thread


def committed(thread: Thread) -> Thread:
    return {**thread, "version": thread["version"] + 1}


class Conversation:
    """Track the version of one loaded snapshot across a turn's saves."""

    def __init__(self, storage: ThreadStorage, thread_id: str):
        self.storage = storage
        self.thread_id = thread_id
        self.version = 0

    async def load(self):
        row = await self.storage.load(self.thread_id)
        if row is None:
            return None
        if (
            not isinstance(row, dict)
            or not isinstance(row.get("state"), str)
            or type(row.get("version")) is not int
            or not 0 < row["version"] < 2**53
        ):
            raise TypeError("Invalid thread snapshot")
        self.version = row["version"]
        wire = to_wire(row)
        if "compression" in wire:
            notes = wire.pop("compression")
            try:
                wire["compressionJson"] = json.dumps(notes, allow_nan=False, separators=(",", ":"))
            except (TypeError, ValueError, RecursionError):
                pass  # Optional notes must not prevent recovery.
        # Decode the saved action independently of the nesting added by the opening request.
        state = json.loads(row["state"])
        if isinstance(state, dict) and "action" in state:
            wire["actionJson"] = json.dumps(state.pop("action"), allow_nan=False, separators=(",", ":"))
        return {**wire, "state": state}

    async def save(self, value: dict) -> bool:
        if self.version == 2**53 - 1:
            raise ValueError("Thread version exhausted")
        state = json.dumps(value["state"], allow_nan=False, separators=(",", ":"))
        row = {**value, "state": state, "version": self.version}
        if "compressionJson" in row:
            row["compression"] = json.loads(row.pop("compressionJson"))
        thread = from_wire(row)
        messages = thread["messages"]
        added = [{k: v for k, v in m.items() if k != "tools"} for m in messages[len(messages) - value["added"] :]]
        committed = await self.storage.save(self.thread_id, thread, added)
        if type(committed) is not bool:
            raise TypeError("Expected a boolean from storage.save")
        if committed:
            self.version += 1
        return committed


class _MemoryStorage:
    def __init__(self) -> None:
        self._rows: dict[str, Thread] = {}

    async def load(self, thread_id: str) -> Thread | None:
        row = self._rows.get(thread_id)
        return deepcopy(row)

    async def save(self, thread_id: str, thread: Thread, added: list[Message]) -> bool:
        row = self._rows.get(thread_id)
        if (row["version"] if row else 0) != thread["version"]:
            return False
        self._rows[thread_id] = deepcopy(committed(thread))
        return True


def memory_storage() -> ThreadStorage:
    """Create an independent in-memory store for one authorized scope on one event loop. Reuse it across calls."""
    return _MemoryStorage()
