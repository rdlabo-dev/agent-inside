import type { DatabaseSync } from 'node:sqlite';
import { sqlStorage } from './sql.js';
import type { ThreadStorage } from './types.js';

/** Use an autocommit node:sqlite database. Share a local file across processes. */
export function sqliteStorage(db: DatabaseSync, options: Pick<ThreadStorage, 'prefix'> = {}): ThreadStorage {
  return sqlStorage(options.prefix, 'sqlite', async (sql, args) => {
    if (db.isTransaction !== false) throw new Error('Thread saves require autocommit');
    const statement = db.prepare(sql);
    return sql.startsWith('SELECT')
      ? (statement.all(...args) as { body: string | null }[])
      : Number(statement.run(...args).changes);
  });
}
