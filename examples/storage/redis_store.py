from agent_inside import memory_storage
from redis.asyncio import Redis

# All access to these keys must go through this module on one event loop.
queue = memory_storage()


class RedisStorage:
    with_lock = queue.with_lock

    def __init__(self, client: Redis, scope: str):
        self.client = client
        self.prefix = "agent-inside:" + scope

    async def load(self, key: str) -> str | None:
        data = await self.client.get(key)
        return data.decode() if isinstance(data, bytes) else data

    async def save(self, key: str, data: str) -> None:
        if await self.client.set(key, data) is not True:
            raise RuntimeError("Thread save failed")
