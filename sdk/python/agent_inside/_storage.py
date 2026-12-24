from ._types import ThreadStorage, _Snapshot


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
