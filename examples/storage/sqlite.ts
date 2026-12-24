import type { ThreadStorage } from '@agent-inside/core';
import type { DatabaseSync } from 'node:sqlite';

export function sqliteStorage(db: DatabaseSync, scope: string): ThreadStorage {
  db.exec(
    'CREATE TABLE IF NOT EXISTS threads (scope TEXT,id TEXT,state TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(scope,id))',
  );
  const read = db.prepare('SELECT state,version FROM threads WHERE scope=? AND id=?');
  const insert = db.prepare('INSERT INTO threads VALUES (?,?,?,1) ON CONFLICT(scope,id) DO NOTHING');
  const update = db.prepare('UPDATE threads SET state=?,version=version+1 WHERE scope=? AND id=? AND version=?');
  return {
    async load(id) {
      return read.get(scope, id) as { state: string; version: number } | undefined;
    },
    async save(id, state, version) {
      if (db.isTransaction) throw new Error('Thread saves require autocommit');
      const result = version === 0 ? insert.run(scope, id, state) : update.run(state, scope, id, version);
      return result.changes === 1;
    },
  };
}
