import sqlite3
from contextlib import asynccontextmanager


class SQLiteStorage:
    def __init__(self, db: sqlite3.Connection, scope: str):
        file = db.execute("PRAGMA database_list").fetchone()[2]
        if not file:
            raise ValueError("Use a file-backed database")
        self.lock_file = file + ".threads-lock"
        self.db = db
        self.prefix = "agent-inside:" + scope
        db.execute("CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, body TEXT NOT NULL)")

    @asynccontextmanager
    async def with_lock(self, key: str):
        # A separate file keeps each snapshot write in autocommit mode.
        lock = sqlite3.connect(self.lock_file, timeout=0, autocommit=True)
        try:
            try:
                lock.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError as error:
                if error.sqlite_errorcode == sqlite3.SQLITE_BUSY:
                    raise RuntimeError("Thread busy") from error
                raise
            yield
        finally:
            lock.close()

    async def load(self, key: str) -> str | None:
        row = self.db.execute("SELECT body FROM threads WHERE id = ?", (key,)).fetchone()
        return row[0] if row else None

    async def save(self, key: str, data: str) -> None:
        if self.db.autocommit is not True or self.db.in_transaction:
            raise RuntimeError("Thread saves require autocommit")
        self.db.execute("INSERT OR REPLACE INTO threads (id, body) VALUES (?, ?)", (key, data))
