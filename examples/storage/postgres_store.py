from contextlib import asynccontextmanager
from contextvars import ContextVar

import asyncpg

session = ContextVar("session")


class PostgresStorage:
    prefix = ""  # inventory_threads.id stores the raw UUID.

    def __init__(self, url: str, owner: str):
        self.url = url
        self.owner = owner

    @asynccontextmanager
    async def with_lock(self, key: str):
        db = await asyncpg.connect(self.url, server_settings={"lock_timeout": "10s"})
        try:
            await db.execute("SELECT pg_advisory_lock(hashtextextended($1, 0))", self.owner + ":" + key)
            token = session.set(db)
            try:
                yield
            finally:
                session.reset(token)
        finally:
            await db.close()  # Releases the session lock. Each save already committed.

    async def load(self, key: str) -> str | None:
        return await session.get().fetchval(
            "SELECT body FROM inventory_threads WHERE owner=$1 AND id=$2", self.owner, key
        )

    async def save(self, key: str, data: str) -> None:
        await session.get().execute(
            """INSERT INTO inventory_threads (owner,id,body) VALUES ($1,$2,$3)
               ON CONFLICT (owner,id) DO UPDATE SET body=excluded.body""",
            self.owner,
            key,
            data,
        )
