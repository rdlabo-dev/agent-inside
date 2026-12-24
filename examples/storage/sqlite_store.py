import sqlite3

from messages import additions, metadata, restore


class SQLiteStorage:
    def __init__(self, db: sqlite3.Connection, scope: str):
        self.db = db
        self.scope = scope
        db.executescript("""CREATE TABLE IF NOT EXISTS agent_inside_threads (
      scope TEXT,id TEXT,state TEXT NOT NULL,active_ids TEXT NOT NULL,compression TEXT,
      version INTEGER NOT NULL,PRIMARY KEY(scope,id)
    );
    CREATE TABLE IF NOT EXISTS agent_inside_messages (
      scope TEXT,id TEXT,message_id INTEGER,role TEXT NOT NULL,content TEXT NOT NULL,
      PRIMARY KEY(scope,id,message_id)
    );""")

    async def load(self, key):
        row = self.db.execute(
            "SELECT state,version,active_ids,CASE WHEN json_valid(compression) THEN compression END AS compression FROM agent_inside_threads WHERE scope=? AND id=?",
            (self.scope, key),
        ).fetchone()
        if row is None:
            return None
        messages = self.db.execute(
            "SELECT message_id,role,content FROM agent_inside_messages WHERE scope=? AND id=? AND message_id IN (SELECT value FROM json_each(?)) ORDER BY message_id",
            (self.scope, key, row[2]),
        ).fetchall()
        return restore(row, messages)

    async def save(self, key, thread, added):
        if self.db.autocommit is not True or self.db.in_transaction:
            raise RuntimeError("Thread saves require autocommit")
        version = thread["version"]
        values = metadata(thread)
        self.db.execute("BEGIN IMMEDIATE")
        try:
            if version == 0:
                result = self.db.execute(
                    "INSERT INTO agent_inside_threads (scope,id,state,active_ids,compression,version) VALUES (?,?,?,?,?,1) ON CONFLICT(scope,id) DO NOTHING",
                    (self.scope, key, *values),
                )
            else:
                result = self.db.execute(
                    "UPDATE agent_inside_threads SET state=?,active_ids=?,compression=?,version=version+1 WHERE scope=? AND id=? AND version=?",
                    (*values, self.scope, key, version),
                )
            if result.rowcount == 1:
                self.db.executemany(
                    "INSERT INTO agent_inside_messages (scope,id,message_id,role,content) VALUES (?,?,?,?,?)",
                    additions(self.scope, key, added),
                )
            self.db.execute("COMMIT")
            return result.rowcount == 1
        except BaseException:
            if self.db.in_transaction:
                self.db.execute("ROLLBACK")
            raise
