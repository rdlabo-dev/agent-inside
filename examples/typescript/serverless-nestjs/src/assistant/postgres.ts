import type { ThreadStorage } from '@agent-inside/core';
import type { Pool } from 'pg';

export function postgres(pool: Pool, owner: string): ThreadStorage {
  return {
    async load(id) {
      const { rows } = await pool.query(
        'SELECT body,version,active_ids,compression FROM inventory_threads WHERE owner=$1 AND id=$2',
        [owner, id],
      );
      const row = rows[0];
      if (!row) return;
      const { rows: messages } = await pool.query(
        'SELECT message_id AS "messageId",role,content FROM inventory_messages WHERE owner=$1 AND id=$2 AND message_id=ANY($3::bigint[]) ORDER BY message_id',
        [owner, id, row.active_ids],
      );
      return {
        state: row.body,
        version: row.version,
        messages: messages.map(m => ({ ...m, messageId: Number(m.messageId) })),
        lastSavedMessageId: Number(messages.at(-1)?.messageId ?? 0),
        ...(row.compression && { compression: row.compression }),
      };
    },
    async save(id, { state, version, messages, lastSavedMessageId, compression }) {
      const args = [owner, id, state, JSON.stringify(messages.map(m => m.messageId)), compression ?? null];
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const result =
          version === 0
            ? await db.query(
                'INSERT INTO inventory_threads (owner,id,body,active_ids,compression,version) VALUES ($1,$2,$3,$4,$5,1) ON CONFLICT DO NOTHING',
                args,
              )
            : await db.query(
                'UPDATE inventory_threads SET body=$3,active_ids=$4,compression=$5,version=version+1 WHERE owner=$1 AND id=$2 AND version=$6',
                [...args, version],
              );
        if (result.rowCount === 1)
          for (const m of messages)
            if (m.messageId > lastSavedMessageId)
              await db.query(
                'INSERT INTO inventory_messages (owner,id,message_id,role,content) VALUES ($1,$2,$3,$4,$5)',
                [owner, id, m.messageId, m.role, m.content],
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
