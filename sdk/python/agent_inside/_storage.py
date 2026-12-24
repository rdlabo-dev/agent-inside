import json

from ._types import ThreadStorage, _Snapshot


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
        return json.loads(row["state"])

    async def save(self, value: object) -> bool:
        if self.version == 2**53 - 1:
            raise ValueError("Thread version exhausted")
        state = json.dumps(value, allow_nan=False, separators=(",", ":"))
        committed = await self.storage.save(self.thread_id, state, self.version)
        if type(committed) is not bool:
            raise TypeError("Expected a boolean from storage.save")
        if committed:
            self.version += 1
        return committed


class _MemoryStorage:
    def __init__(self) -> None:
        self._rows: dict[str, _Snapshot] = {}

    async def load(self, thread_id: str) -> _Snapshot | None:
        row = self._rows.get(thread_id)
        return row.copy() if row else None

    async def save(self, thread_id: str, state: str, version: int) -> bool:
        row = self._rows.get(thread_id)
        if (row["version"] if row else 0) != version:
            return False
        self._rows[thread_id] = {"state": state, "version": version + 1}
        return True


def memory_storage() -> ThreadStorage:
    """Create an independent in-memory store for one authorized scope on one event loop. Reuse it across calls."""
    return _MemoryStorage()
