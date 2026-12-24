import sqlite3


class SQLiteStorage:
    def __init__(self, db: sqlite3.Connection, scope: str):
        self.db = db
        self.scope = scope
        db.execute(
            "CREATE TABLE IF NOT EXISTS threads (scope TEXT,id TEXT,state TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(scope,id))"
        )

    async def load(self, key):
        row = self.db.execute("SELECT state,version FROM threads WHERE scope=? AND id=?", (self.scope, key)).fetchone()
        return dict(state=row[0], version=row[1]) if row else None

    async def save(self, key, state, version):
        if self.db.autocommit is not True or self.db.in_transaction:
            raise RuntimeError("Thread saves require autocommit")
        if version == 0:
            result = self.db.execute(
                "INSERT INTO threads VALUES (?,?,?,1) ON CONFLICT(scope,id) DO NOTHING", (self.scope, key, state)
            )
        else:
            result = self.db.execute(
                "UPDATE threads SET state=?,version=version+1 WHERE scope=? AND id=? AND version=?",
                (state, self.scope, key, version),
            )
        return result.rowcount == 1
