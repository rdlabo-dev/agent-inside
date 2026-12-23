import { memoryStorage, type ThreadStorage } from '@agent-inside/core';
import type { DatabaseSync } from 'node:sqlite';

// This process is the only writer. Use a dedicated connection in autocommit mode.
const queue = memoryStorage();

export function sqliteStorage(db: DatabaseSync, scope: string): ThreadStorage {
  db.exec('CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
  const read = db.prepare('SELECT body FROM threads WHERE id = ?');
  const write = db.prepare('INSERT OR REPLACE INTO threads (id, body) VALUES (?, ?)');
  return {
    prefix: 'agent-inside:' + scope,
    withLock: queue.withLock,
    async load(key) {
      return read.get(key)?.body as string | undefined;
    },
    async save(key, data) {
      if (db.isTransaction) throw new Error('Thread saves require autocommit');
      write.run(key, data);
    },
  };
}
