import type { ThreadStorage } from '@agent-inside/core';
import { DatabaseSync } from 'node:sqlite';

export function sqliteStorage(db: DatabaseSync, scope: string): ThreadStorage {
  const file = db.location();
  if (!file) throw new Error('Use a file-backed database');
  db.exec('CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
  const read = db.prepare('SELECT body FROM threads WHERE id = ?');
  const write = db.prepare('INSERT OR REPLACE INTO threads (id, body) VALUES (?, ?)');
  return {
    prefix: 'agent-inside:' + scope,
    async withLock(_key, work) {
      // A separate file keeps each snapshot write in autocommit mode.
      const lock = new DatabaseSync(file + '.threads-lock', { timeout: 0 });
      try {
        try {
          lock.exec('BEGIN IMMEDIATE');
        } catch (error) {
          if (error instanceof Error && 'errcode' in error && error.errcode === 5)
            throw new Error('Thread busy', { cause: error });
          throw error;
        }
        return await work();
      } finally {
        lock.close();
      }
    },
    async load(key) {
      return read.get(key)?.body as string | undefined;
    },
    async save(key, data) {
      if (db.isTransaction) throw new Error('Thread saves require autocommit');
      write.run(key, data);
    },
  };
}
