import { sqlStorage } from './sql.js';
import type { ThreadStorage } from './types.js';

/** Use a mysql2 promise pool or connection on an uncached, autocommit primary. */
export function mysqlStorage(
  client: { execute(sql: string, values: string[]): Promise<[unknown, unknown]> },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  return sqlStorage(options.prefix, 'mysql', async (sql, args) => {
    const [result] = await client.execute(sql, args);
    return Array.isArray(result) ? result : (result as { affectedRows: number }).affectedRows;
  });
}
