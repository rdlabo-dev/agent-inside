import sqlite3

from agent_inside import memory_storage

# One event loop owns this database. Use a dedicated connection in autocommit mode.
queue = memory_storage()


class SQLiteStorage:
    with_lock = queue.with_lock

    def __init__(self, db: sqlite3.Connection, scope: str):
        self.db = db
        self.prefix = "agent-inside:" + scope
        db.execute("CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, body TEXT NOT NULL)")

    async def load(self, key: str) -> str | None:
        row = self.db.execute("SELECT body FROM threads WHERE id = ?", (key,)).fetchone()
        return row[0] if row else None

    async def save(self, key: str, data: str) -> None:
        if self.db.autocommit is not True or self.db.in_transaction:
            raise RuntimeError("Thread saves require autocommit")
        self.db.execute("INSERT OR REPLACE INTO threads (id, body) VALUES (?, ?)", (key, data))
