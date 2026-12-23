from asyncio import Lock
from weakref import WeakValueDictionary

from ._types import ThreadStorage


class _MemoryStorage:
    def __init__(self) -> None:
        self._rows: dict[str, str] = {}
        # Holders and waiters keep the same lock alive until the last one exits.
        self._locks: WeakValueDictionary[str, Lock] = WeakValueDictionary()

    def with_lock(self, thread_id: str) -> Lock:
        return self._locks.setdefault(thread_id, Lock())

    async def load(self, thread_id: str) -> str | None:
        return self._rows.get(thread_id)

    async def save(self, thread_id: str, data: str) -> None:
        self._rows[thread_id] = data


def memory_storage() -> ThreadStorage:
    """Create an independent in-memory store for one authorized scope on one event loop. Reuse it across calls."""
    return _MemoryStorage()
