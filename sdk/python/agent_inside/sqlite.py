import sqlite3

from ._sql import SQLStorage
from ._types import ThreadStorage


def sqlite_storage(db: sqlite3.Connection, *, prefix: str | None = None) -> ThreadStorage:
    """Use a sqlite3 connection with autocommit=True. Share a local file across processes."""

    async def execute(sql: str, *args: str) -> object:
        if db.autocommit is not True or db.in_transaction:
            raise RuntimeError("Thread saves require autocommit")
        cursor = db.execute(sql, args)
        if cursor.description:
            row = cursor.fetchone()
            if row is None:
                raise RuntimeError("Thread lock lost")
            return row[0]
        return cursor.rowcount == 1

    return SQLStorage(prefix, execute, "sqlite")
