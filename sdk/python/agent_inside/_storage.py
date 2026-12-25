import json
from copy import deepcopy

from ._types import Message, Thread, ThreadStorage


def _compression_json(value):
    try:
        return json.dumps(value, allow_nan=False, separators=(",", ":"))
    except (TypeError, ValueError, RecursionError):
        return None


def to_wire(thread: Thread):
    row = {
        "version": thread["version"],
        "state": thread["state"],
        "messages": [
            {"messageId": m["message_id"], "role": m["role"], "content": m["content"]} for m in thread["messages"]
        ],
    }
    if (
        (compression := thread.get("compression"))
        and isinstance(compression, dict)
        and all(key in compression for key in ("message_id", "summary", "goals"))
    ):
        row["compression"] = {key: value for key, value in compression.items() if key != "message_id"}
        row["compression"]["messageId"] = compression["message_id"]
    return row


def from_wire(row) -> Thread:
    thread: Thread = {
        "version": row["version"],
        "state": row["state"],
        "messages": [
            {"message_id": m["messageId"], "role": m["role"], "content": m["content"]} for m in row["messages"]
        ],
    }
    if (
        (compression := row.get("compression"))
        and isinstance(compression, dict)
        and all(key in compression for key in ("messageId", "summary", "goals"))
    ):
        thread["compression"] = {key: value for key, value in compression.items() if key != "messageId"}
        thread["compression"]["message_id"] = compression["messageId"]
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
            compression = _compression_json(wire["compression"])
            if compression is None:
                del wire["compression"]
            else:
                wire["compression"] = compression
        return {**wire, "state": json.loads(row["state"])}

    async def save(self, value: dict) -> bool:
        if self.version == 2**53 - 1:
            raise ValueError("Thread version exhausted")
        state = json.dumps(value["state"], allow_nan=False, separators=(",", ":"))
        thread = from_wire({**value, "state": state, "version": self.version})
        messages = thread["messages"]
        committed = await self.storage.save(self.thread_id, thread, messages[len(messages) - value["added"] :])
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
