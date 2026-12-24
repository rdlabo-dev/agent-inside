import { sqlStorage } from './sql.js';
import type { ThreadStorage } from './types.js';

/** Use a pg pool or client on an autocommit PostgreSQL primary. */
export function postgresStorage(
  client: {
    query(sql: string, values: string[]): Promise<{ rows: { body: string | null }[]; rowCount: number | null }>;
  },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  return sqlStorage(options.prefix, 'postgres', async (sql, args) => {
    const { rows, rowCount } = await client.query(sql, args);
    return rows.length ? rows : (rowCount ?? 0);
  });
}
