import type { ThreadStorage, Message } from '@agent-inside/core';
import type { DatabaseSync } from 'node:sqlite';

export function sqliteStorage(db: DatabaseSync, userId: string): ThreadStorage {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_inside_threads (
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
      ON agent_inside_messages(thread_id, coalesce(removed_version, 1 << 53));`);
  const read = db.prepare(
    'SELECT state,version,CASE WHEN json_valid(compression) THEN compression END AS compression FROM agent_inside_threads WHERE user_id=? AND thread_id=?',
  );
  // Escape embedded NULs before node:sqlite converts SQLite text to a JS string.
  const messages = db.prepare(
    'SELECT message_id AS messageId,role,json_quote(content) AS content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=? AND thread_id=? AND added_version<=? AND coalesce(removed_version, 1 << 53)>? ORDER BY message_id',
  );
  const insert = db.prepare(
    'INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES (?,?,?,?,1) ON CONFLICT(thread_id) DO NOTHING',
  );
  const update = db.prepare(
    'UPDATE agent_inside_threads SET state=?,compression=?,version=version+1 WHERE user_id=? AND thread_id=? AND version=?',
  );
  const retire = db.prepare(
    'UPDATE agent_inside_messages SET removed_version=? WHERE thread_id=? AND coalesce(removed_version, 1 << 53)=(1 << 53) AND message_id NOT IN (SELECT value FROM json_each(?))',
  );
  const append = db.prepare(
    'INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES (?,?,?,?,?)',
  );
  return {
    async load(id) {
      const row = read.get(userId, id);
      if (!row) return;
      const compression = row.compression == null ? null : JSON.parse(String(row.compression));
      const active = messages.all(userId, id, row.version, row.version) as Message[];
      return {
        state: row.state as string,
        version: row.version as number,
        messages: active.map(m => ({ ...m, content: JSON.parse(m.content) })),
        ...(compression !== null && typeof compression === 'object' && !Array.isArray(compression) && { compression }),
      };
    },
    async save(id, thread, added) {
      const { state, version, messages, compression } = thread;
      if (db.isTransaction) throw new Error('Thread saves require autocommit');
      const ids = JSON.stringify(messages.map(m => m.messageId));
      const notes = compression ? JSON.stringify(compression) : null;
      db.exec('BEGIN IMMEDIATE');
      try {
        const result =
          version === 0 ? insert.run(userId, id, state, notes) : update.run(state, notes, userId, id, version);
        if (result.changes === 1) {
          retire.run(version + 1, id, ids);
          for (const m of added) {
            append.run(id, m.messageId, m.role, m.content, version + 1);
          }
        }
        db.exec('COMMIT');
        return result.changes === 1;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
