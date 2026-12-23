import asyncio
from contextlib import asynccontextmanager
from contextvars import ContextVar
from pathlib import Path
from uuid import uuid4

from redis.asyncio import Redis

script = Path(__file__).with_name("thread.lua").read_text()


class RedisStorage:
    def __init__(self, client: Redis, scope: str):
        self.client = client
        self.prefix = "agent-inside:" + scope
        self.owner = ContextVar("owner")

    async def command(self, key, operation, *data):
        return await self.client.eval(script, 2, key, "lock:" + key, operation, self.owner.get(), *data)

    async def renew(self, key):
        while True:
            await asyncio.sleep(10)
            await self.command(key, "renew")

    @asynccontextmanager
    async def with_lock(self, key: str):
        token = self.owner.set(str(uuid4()))
        try:
            if not await self.command(key, "acquire"):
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
        return data.decode() if isinstance(data, bytes) else data

    async def save(self, key: str, data: str) -> None:
        await self.command(key, "save", data)
