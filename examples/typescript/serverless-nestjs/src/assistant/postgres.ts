import type { ThreadStorage } from '@agent-inside/core';
import type { Pool } from 'pg';

export function postgres(pool: Pool, scope: string): ThreadStorage {
  return {
    async load(id) {
      const { rows } = await pool.query(
        'SELECT state,version,active_ids,compression FROM agent_inside_threads WHERE scope=$1 AND id=$2',
        [scope, id],
      );
      const row = rows[0];
      if (!row) return;
      const { rows: messages } = await pool.query(
        'SELECT message_id AS "messageId",role,content FROM agent_inside_messages WHERE scope=$1 AND id=$2 AND message_id=ANY($3::bigint[]) ORDER BY message_id',
        [scope, id, row.active_ids],
      );
      return {
        state: row.state,
        version: row.version,
        messages: messages.map(m => ({ ...m, messageId: Number(m.messageId) })),
        ...(row.compression && { compression: row.compression }),
      };
    },
    async save(id, { state, version, messages, compression }, added) {
      const args = [scope, id, state, JSON.stringify(messages.map(m => m.messageId)), compression ?? null];
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const result =
          version === 0
            ? await db.query(
                'INSERT INTO agent_inside_threads (scope,id,state,active_ids,compression,version) VALUES ($1,$2,$3,$4,$5,1) ON CONFLICT DO NOTHING',
                args,
              )
            : await db.query(
                'UPDATE agent_inside_threads SET state=$3,active_ids=$4,compression=$5,version=version+1 WHERE scope=$1 AND id=$2 AND version=$6',
                [...args, version],
              );
        if (result.rowCount === 1)
          for (const m of added)
            await db.query(
              'INSERT INTO agent_inside_messages (scope,id,message_id,role,content) VALUES ($1,$2,$3,$4,$5)',
              [scope, id, m.messageId, m.role, m.content],
            );
        await db.query('COMMIT');
        return result.rowCount === 1;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
