import { leasedStorage } from './lease.js';
import statements from './thread-sql.js';

export function sqlStorage(
  prefix: string | undefined,
  dialect: keyof typeof statements,
  execute: (sql: string, args: string[]) => Promise<number | { body: string | null }[]>,
) {
  const sql = statements[dialect];
  function query(op: keyof typeof sql, ...args: string[]) {
    return execute(sql[op], args);
  }
  return leasedStorage(prefix, async (key, token, op, data) => {
    if (op === 'acquire') {
      if (new TextEncoder().encode(key).length > 512) throw new Error('Thread key too long');
      await query('insert', key);
      return (await query('acquire', token, key)) === 1 ? 'OK' : null;
    }
    if (op === 'load') {
      const rows = await query('load', key, token);
      if (Array.isArray(rows) && rows.length === 1) return rows[0].body;
    } else if (op === 'save') {
      if ((await query('save', data!, key, token)) === 1) return 'OK';
      // MySQL can report zero changes for an identical snapshot.
      if (dialect === 'mysql') {
        const rows = await query('load', key, token);
        if (Array.isArray(rows) && rows.length === 1 && rows[0].body === data) return 'OK';
      }
    } else {
      if (op === 'release' && (await query('discard', key, token)) === 1) return 'OK';
      if ((await query(op, key, token)) === 1) return 'OK';
    }
    throw new Error('Thread lock lost');
  });
}
