from ._sql import SQLStorage
from ._types import ThreadStorage, _MySQLPool


def mysql_storage(pool: _MySQLPool, *, prefix: str | None = None) -> ThreadStorage:
    """Use an aiomysql pool on an uncached, autocommit primary with utf8mb4."""

    async def execute(sql: str, *args: str) -> object:
        async with pool.acquire() as db, db.cursor() as cursor:
            if not db.get_autocommit():
                raise RuntimeError("Thread saves require autocommit")
            await cursor.execute(sql.replace("?", "%s"), args)
            if cursor.description:
                row = await cursor.fetchone()
                if row is None:
                    raise RuntimeError("Thread lock lost")
                return row[0]
            return cursor.rowcount == 1

    return SQLStorage(prefix, execute, "mysql")
