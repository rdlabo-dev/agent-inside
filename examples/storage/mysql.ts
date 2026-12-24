import type { ThreadStorage } from '@agent-inside/core';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

// Pass a pool on the primary with autocommit enabled.
export function mysqlStorage(pool: Pick<Pool, 'execute'>, scope: string): ThreadStorage {
  return {
    async load(id) {
      const [rows] = await pool.execute<RowDataPacket[]>('SELECT state, version FROM threads WHERE scope=? AND id=?', [
        scope,
        id,
      ]);
      const row = rows[0];
      return row && { state: row.state, version: row.version };
    },
    async save(id, state, version) {
      if (version === 0) {
        try {
          await pool.execute('INSERT INTO threads (scope,id,state,version) VALUES (?,?,?,1)', [scope, id, state]);
          return true;
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY') return false;
          throw error;
        }
      }
      const [result] = await pool.execute<ResultSetHeader>(
        'UPDATE threads SET state=?,version=version+1 WHERE scope=? AND id=? AND version=?',
        [state, scope, id, version],
      );
      return result.affectedRows === 1;
    },
  };
}
