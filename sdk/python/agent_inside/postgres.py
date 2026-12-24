from ._sql import SQLStorage
from ._types import ThreadStorage, _PostgresPool


def postgres_storage(pool: _PostgresPool, *, prefix: str | None = None) -> ThreadStorage:
    """Use an asyncpg pool on a PostgreSQL primary."""

    async def execute(sql: str, *args: str) -> object:
        if sql.startswith("SELECT"):
            row = await pool.fetchrow(sql, *args)
            if row is None:
                raise RuntimeError("Thread lock lost")
            return row[0]
        return (await pool.execute(sql, *args)).endswith(" 1")

    return SQLStorage(prefix, execute, "postgres")
