from asyncio import Lock
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from weakref import WeakValueDictionary

from ._types import ThreadStorage, _KeyValueClient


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


class _KeyValueStorage:
    def __init__(
        self, client: _KeyValueClient, with_lock: Callable[[str], AbstractAsyncContextManager[None]], prefix: str | None
    ) -> None:
        self._client = client
        self.with_lock = with_lock
        if prefix is not None:
            self.prefix = prefix

    async def load(self, thread_id: str) -> str | None:
        value = await self._client.get(thread_id.encode())
        if isinstance(value, bytes):
            return value.decode()
        if value is None or isinstance(value, str):
            return value
        raise TypeError("Invalid stored snapshot")

    async def save(self, thread_id: str, data: str) -> None:
        result = await self._client.set(thread_id.encode(), data.encode())
        if result is not True and result not in ("OK", b"OK"):
            raise RuntimeError("Failed to save thread")


def key_value_storage(
    client: _KeyValueClient, *, with_lock: Callable[[str], AbstractAsyncContextManager[None]], prefix: str | None = None
) -> ThreadStorage:
    """Store snapshots with an async Redis or Memcached client and an app lock shared by all workers."""
    return _KeyValueStorage(client, with_lock, prefix)
