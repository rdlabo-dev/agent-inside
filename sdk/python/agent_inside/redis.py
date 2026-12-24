from importlib.resources import files

from ._lease import LeaseStorage
from ._types import ThreadStorage, _RedisClient

_script = files("agent_inside").joinpath("thread.lua").read_text(encoding="utf-8")


class _RedisStorage(LeaseStorage):
    def __init__(self, client: _RedisClient, prefix: str | None):
        self.client = client
        super().__init__(prefix)

    async def command(self, key: str, operation: str, *data: str) -> object:
        return await self.client.eval(_script, 2, key, "lock:" + key, operation, self.owner.get(), *data)


def redis_storage(client: _RedisClient, *, prefix: str | None = None) -> ThreadStorage:
    """Store threads on a single Redis or Valkey primary with a redis.asyncio client. Use a trusted prefix for each authorized scope."""
    return _RedisStorage(client, prefix)
