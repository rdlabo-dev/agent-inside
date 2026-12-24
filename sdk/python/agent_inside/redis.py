import json
from importlib.resources import files

from ._storage import committed, from_wire, to_wire
from ._types import Message, Thread, ThreadStorage, _RedisClient

_script = files("agent_inside").joinpath("thread.lua").read_text(encoding="utf-8")


class _RedisStorage:
    def __init__(self, client: _RedisClient, prefix: str):
        if not isinstance(prefix, str):
            raise TypeError("Expected a string storage prefix")
        self.client = client
        self.prefix = prefix

    async def command(self, thread_id: str, *args: str):
        key = f"{self.prefix}:{thread_id}" if self.prefix else thread_id
        return await self.client.eval(_script, 1, key, *args)

    async def load(self, thread_id: str) -> Thread | None:
        row = await self.command(thread_id)
        if row is None:
            return None
        state, version = row
        thread = from_wire(json.loads(state))
        if thread["version"] != int(version):
            raise ValueError("Invalid thread version")
        return thread

    async def save(self, thread_id: str, thread: Thread, added: list[Message]) -> bool:
        result = await self.command(
            thread_id,
            str(thread["version"]),
            json.dumps(to_wire(committed(thread)), ensure_ascii=False, separators=(",", ":")),
        )
        if type(result) is not int or result not in (0, 1):
            raise TypeError("Invalid Redis save result")
        return result == 1


def redis_storage(client: _RedisClient, *, prefix: str = "agent-inside") -> ThreadStorage:
    """Store threads on a Redis or Valkey primary with redis.asyncio. Scope the key prefix to the authorized caller."""
    return _RedisStorage(client, prefix)
