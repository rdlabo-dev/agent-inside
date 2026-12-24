import type { ThreadStorage, Message } from '@agent-inside/core';
import type { DatabaseSync } from 'node:sqlite';

export function sqliteStorage(db: DatabaseSync, scope: string): ThreadStorage {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_inside_threads (
      scope TEXT,id TEXT,state TEXT NOT NULL,active_ids TEXT NOT NULL,compression TEXT,
      version INTEGER NOT NULL,PRIMARY KEY(scope,id)
    );
    CREATE TABLE IF NOT EXISTS agent_inside_messages (
      scope TEXT,id TEXT,message_id INTEGER,role TEXT NOT NULL,content TEXT NOT NULL,
      PRIMARY KEY(scope,id,message_id)
    );`);
  const read = db.prepare(
    'SELECT state,version,active_ids,CASE WHEN json_valid(compression) THEN compression END AS compression FROM agent_inside_threads WHERE scope=? AND id=?',
  );
  const messages = db.prepare(
    'SELECT message_id AS messageId,role,content FROM agent_inside_messages WHERE scope=? AND id=? AND message_id IN (SELECT value FROM json_each(?)) ORDER BY message_id',
  );
  const insert = db.prepare(
    'INSERT INTO agent_inside_threads (scope,id,state,active_ids,compression,version) VALUES (?,?,?,?,?,1) ON CONFLICT(scope,id) DO NOTHING',
  );
  const update = db.prepare(
    'UPDATE agent_inside_threads SET state=?,active_ids=?,compression=?,version=version+1 WHERE scope=? AND id=? AND version=?',
  );
  const append = db.prepare('INSERT INTO agent_inside_messages (scope,id,message_id,role,content) VALUES (?,?,?,?,?)');
  return {
    async load(id) {
      const row = read.get(scope, id);
      if (!row) return;
      const active = messages.all(scope, id, row.active_ids) as Message[];
      return {
        state: row.state as string,
        version: row.version as number,
        messages: active,
        ...(row.compression != null && { compression: JSON.parse(String(row.compression)) }),
      };
    },
    async save(id, { state, version, messages, compression }, added) {
      if (db.isTransaction) throw new Error('Thread saves require autocommit');
      const ids = JSON.stringify(messages.map(m => m.messageId));
      const notes = compression ? JSON.stringify(compression) : null;
      db.exec('BEGIN IMMEDIATE');
      try {
        const result =
          version === 0 ? insert.run(scope, id, state, ids, notes) : update.run(state, ids, notes, scope, id, version);
        if (result.changes === 1)
          for (const m of added) {
            append.run(scope, id, m.messageId, m.role, m.content);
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
