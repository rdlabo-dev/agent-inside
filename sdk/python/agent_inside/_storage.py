import json
from copy import deepcopy

from ._types import Thread, ThreadStorage


def to_wire(thread: Thread):
    row = {
        "version": thread["version"],
        "state": thread["state"],
        "lastSavedMessageId": thread["last_saved_message_id"],
        "messages": [
            {"messageId": m["message_id"], "role": m["role"], "content": m["content"]} for m in thread["messages"]
        ],
    }
    if "compression" in thread:
        c = thread["compression"]
        row["compression"] = {"messageId": c["message_id"], "data": c["data"]}
    return row


def from_wire(row) -> Thread:
    thread: Thread = {
        "version": row["version"],
        "state": row["state"],
        "last_saved_message_id": row["lastSavedMessageId"],
        "messages": [
            {"message_id": m["messageId"], "role": m["role"], "content": m["content"]} for m in row["messages"]
        ],
    }
    if "compression" in row:
        c = row["compression"]
        thread["compression"] = {"message_id": c["messageId"], "data": c["data"]}
    return thread


def committed(thread: Thread) -> Thread:
    messages = thread["messages"]
    return {
        **thread,
        "version": thread["version"] + 1,
        "last_saved_message_id": messages[-1]["message_id"] if messages else thread["last_saved_message_id"],
    }


class Conversation:
    """Track the version of one loaded snapshot across a turn's saves."""

    def __init__(self, storage: ThreadStorage, thread_id: str):
        self.storage = storage
        self.thread_id = thread_id
        self.version = 0
        self.last_saved_message_id = 0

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
        self.last_saved_message_id = row["last_saved_message_id"]
        return {**to_wire(row), "state": json.loads(row["state"])}

    async def save(self, value: dict) -> bool:
        if self.version == 2**53 - 1:
            raise ValueError("Thread version exhausted")
        state = json.dumps(value["state"], allow_nan=False, separators=(",", ":"))
        thread = from_wire(
            {**value, "state": state, "version": self.version, "lastSavedMessageId": self.last_saved_message_id}
        )
        committed = await self.storage.save(self.thread_id, thread)
        if type(committed) is not bool:
            raise TypeError("Expected a boolean from storage.save")
        if committed:
            self.version += 1
            self.last_saved_message_id = value["lastSavedMessageId"]
        return committed


class _MemoryStorage:
    def __init__(self) -> None:
        self._rows: dict[str, Thread] = {}

    async def load(self, thread_id: str) -> Thread | None:
        row = self._rows.get(thread_id)
        return deepcopy(row)

    async def save(self, thread_id: str, thread: Thread) -> bool:
        row = self._rows.get(thread_id)
        if (row["version"] if row else 0) != thread["version"]:
            return False
        self._rows[thread_id] = deepcopy(committed(thread))
        return True


def memory_storage() -> ThreadStorage:
    """Create an independent in-memory store for one authorized scope on one event loop. Reuse it across calls."""
    return _MemoryStorage()
