import json
import sqlite3

from messages import additions, metadata, restore


class SQLiteStorage:
    def __init__(self, db: sqlite3.Connection, user_id: str):
        self.db = db
        self.user_id = user_id
        db.executescript("""CREATE TABLE IF NOT EXISTS agent_inside_threads (
      user_id TEXT NOT NULL,thread_id TEXT NOT NULL,state TEXT NOT NULL,compression TEXT,
      version INTEGER NOT NULL,PRIMARY KEY(thread_id)
    );
    CREATE TABLE IF NOT EXISTS agent_inside_messages (
      thread_id TEXT NOT NULL,message_id INTEGER NOT NULL,role TEXT NOT NULL,content TEXT NOT NULL,
      added_version INTEGER NOT NULL,removed_version INTEGER,
      FOREIGN KEY(thread_id) REFERENCES agent_inside_threads(thread_id),
      PRIMARY KEY(thread_id,message_id)
    );
    -- Active messages sort after every valid thread version (at most 2^53 - 1).
    CREATE INDEX IF NOT EXISTS agent_inside_messages_visible
      ON agent_inside_messages(thread_id, coalesce(removed_version, 1 << 53));""")

    async def load(self, key):
        row = self.db.execute(
            "SELECT state,version,CASE WHEN json_valid(compression) THEN compression END AS compression FROM agent_inside_threads WHERE user_id=? AND thread_id=?",
            (self.user_id, key),
        ).fetchone()
        if row is None:
            return None
        messages = self.db.execute(
            "SELECT message_id,role,content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=? AND thread_id=? AND added_version<=? AND coalesce(removed_version, 1 << 53)>? ORDER BY message_id",
            (self.user_id, key, row[1], row[1]),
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
                    "INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES (?,?,?,?,1) ON CONFLICT(thread_id) DO NOTHING",
                    (self.user_id, key, *values),
                )
            else:
                result = self.db.execute(
                    "UPDATE agent_inside_threads SET state=?,compression=?,version=version+1 WHERE user_id=? AND thread_id=? AND version=?",
                    (*values, self.user_id, key, version),
                )
            if result.rowcount == 1:
                self.db.execute(
                    "UPDATE agent_inside_messages SET removed_version=? WHERE thread_id=? AND coalesce(removed_version, 1 << 53)=(1 << 53) AND message_id NOT IN (SELECT value FROM json_each(?))",
                    (version + 1, key, json.dumps([m["message_id"] for m in thread["messages"]])),
                )
                self.db.executemany(
                    "INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES (?,?,?,?,?)",
                    additions(key, thread["version"] + 1, added),
                )
            self.db.execute("COMMIT")
            return result.rowcount == 1
        except BaseException:
            if self.db.in_transaction:
                self.db.execute("ROLLBACK")
            raise
