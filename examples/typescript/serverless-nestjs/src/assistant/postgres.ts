import type { ThreadStorage } from '@agent-inside/core';
import type { Pool } from 'pg';

export function postgres(pool: Pool, userId: string): ThreadStorage {
  return {
    async load(id) {
      const { rows } = await pool.query(
        'SELECT state,version,compression::text AS compression FROM agent_inside_threads WHERE user_id=$1 AND thread_id=$2',
        [userId, id],
      );
      const row = rows[0];
      if (!row) return;
      const { rows: messages } = await pool.query(
        'SELECT message_id AS "messageId",role,content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=$1 AND thread_id=$2 AND added_version<=$3 AND (removed_version IS NULL OR removed_version>$3) ORDER BY message_id',
        [userId, id, row.version],
      );
      return {
        state: row.state,
        version: row.version,
        messages: messages.map(m => ({ ...m, messageId: Number(m.messageId) })),
        ...(row.compression && { compression: row.compression }),
      };
    },
    async save(id, thread, added) {
      const { state, version, messages, compression } = thread;
      const args = [
        userId,
        id,
        state,
        compression == null ? null : typeof compression === 'string' ? compression : JSON.stringify(compression),
      ];
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const result =
          version === 0
            ? await db.query(
                'INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES ($1,$2,$3,$4,1) ON CONFLICT DO NOTHING',
                args,
              )
            : await db.query(
                'UPDATE agent_inside_threads SET state=$3,compression=$4,version=version+1 WHERE user_id=$1 AND thread_id=$2 AND version=$5',
                [...args, version],
              );
        if (result.rowCount === 1) {
          await db.query(
            'UPDATE agent_inside_messages SET removed_version=$2 WHERE thread_id=$1 AND removed_version IS NULL AND NOT (message_id=ANY($3::bigint[]))',
            [id, version + 1, messages.map(m => m.messageId)],
          );
          for (const m of added)
            await db.query(
              'INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES ($1,$2,$3,$4,$5)',
              [id, m.messageId, m.role, m.content, version + 1],
            );
        }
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
