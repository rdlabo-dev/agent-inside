import type { ThreadStorage } from '@agent-inside/core';
import type { Pool } from 'pg';

export function postgres(pool: Pool, owner: string): ThreadStorage {
  return {
    async load(id) {
      const { rows } = await pool.query(
        'SELECT body AS state,version FROM inventory_threads WHERE owner=$1 AND id=$2',
        [owner, id],
      );
      return rows[0];
    },
    async save(id, state, version) {
      const result =
        version === 0
          ? await pool.query(
              'INSERT INTO inventory_threads (owner,id,body,version) VALUES ($1,$2,$3,1) ON CONFLICT DO NOTHING',
              [owner, id, state],
            )
          : await pool.query(
              'UPDATE inventory_threads SET body=$3,version=version+1 WHERE owner=$1 AND id=$2 AND version=$4',
              [owner, id, state, version],
            );
      return result.rowCount === 1;
    },
  };
}
