from collections.abc import Awaitable, Callable

from ._lease import LeaseStorage
from ._queries import statements


class SQLStorage(LeaseStorage):
    def __init__(self, prefix: str | None, execute: Callable[..., Awaitable[object]], dialect: str):
        super().__init__(prefix)
        self.execute = execute
        self.sql = statements(dialect)

    async def command(self, key: str, operation: str, *data: str) -> object:
        owner = self.owner.get()
        if operation == "acquire":
            if len(key.encode()) > 512:
                raise ValueError("Thread key too long")
            await self.execute(self.sql["insert"], key)
            return "OK" if await self.execute(self.sql["acquire"], owner, key) else None
        if operation == "load":
            return await self.execute(self.sql["load"], key, owner)
        if operation == "release" and await self.execute(self.sql["discard"], key, owner):
            return "OK"
        if await self.execute(self.sql[operation], *data, key, owner):
            return "OK"
        if operation == "save" and await self.execute(self.sql["load"], key, owner) == data[0]:
            return "OK"
        raise RuntimeError("Thread lock lost")
