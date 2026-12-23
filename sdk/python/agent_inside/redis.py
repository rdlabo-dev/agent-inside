import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from contextvars import ContextVar
from importlib.resources import files
from uuid import uuid4

from ._types import ThreadStorage, _RedisClient

_script = files("agent_inside").joinpath("thread.lua").read_text(encoding="utf-8")


class _RedisStorage:
    def __init__(self, client: _RedisClient, prefix: str | None):
        self.client = client
        if prefix is not None:
            self.prefix = prefix
        self.owner = ContextVar[str]("owner")

    async def command(self, key: str, operation: str, *data: str) -> object:
        return await self.client.eval(_script, 2, key, "lock:" + key, operation, self.owner.get(), *data)

    async def renew(self, key: str) -> None:
        while True:
            await asyncio.sleep(10)
            await self.command(key, "renew")

    @asynccontextmanager
    async def with_lock(self, key: str) -> AsyncIterator[None]:
        token = self.owner.set(str(uuid4()))
        try:
            if await self.command(key, "acquire") not in (b"OK", "OK"):
                raise RuntimeError("Thread busy")
            renewal = asyncio.create_task(self.renew(key))
            try:
                yield
            finally:
                renewal.cancel()
                await asyncio.gather(renewal, return_exceptions=True)
                await self.command(key, "release")
        finally:
            self.owner.reset(token)

    async def load(self, key: str) -> str | None:
        data = await self.command(key, "load")
        if data is None or isinstance(data, str):
            return data
        if isinstance(data, bytes):
            return data.decode()
        raise TypeError("Invalid snapshot")

    async def save(self, key: str, data: str) -> None:
        if await self.command(key, "save", data) not in (b"OK", "OK"):
            raise RuntimeError("Thread save failed")


def redis_storage(client: _RedisClient, *, prefix: str | None = None) -> ThreadStorage:
    """Store threads on a single Redis or Valkey primary with a redis.asyncio client. Use a trusted prefix for each authorized scope."""
    return _RedisStorage(client, prefix)
