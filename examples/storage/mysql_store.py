from contextlib import asynccontextmanager
from contextvars import ContextVar

import aiomysql

session = ContextVar("session")


class MySQLStorage:
    def __init__(self, config: dict, scope: str):
        self.config = config
        self.prefix = "agent-inside:" + scope

    @asynccontextmanager
    async def with_lock(self, key: str):
        async with aiomysql.connect(**self.config, charset="utf8mb4", autocommit=True) as db:
            async with db.cursor() as cursor:
                # MySQL lock names have a 64-character limit.
                await cursor.execute("SELECT GET_LOCK(SHA2(%s, 256), 10)", (key,))
                if await cursor.fetchone() != (1,):
                    raise RuntimeError("Thread lock unavailable")
                token = session.set(cursor)
                try:
                    yield
                finally:
                    session.reset(token)
        # Closing the dedicated connection releases its lock.

    async def load(self, key: str) -> str | None:
        cursor = session.get()
        await cursor.execute("SELECT body FROM threads WHERE id = %s", (key,))
        row = await cursor.fetchone()
        return row[0] if row else None

    async def save(self, key: str, data: str) -> None:
        await session.get().execute(
            "INSERT INTO threads (id, body) VALUES (%s, %s) ON DUPLICATE KEY UPDATE body = %s", (key, data, data)
        )
