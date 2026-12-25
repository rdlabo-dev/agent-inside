import type { ThreadStorage } from '@agent-inside/core';
import type { Pool } from 'pg';

// Return the object shape read by earlier SDKs only when its numbers survive that round trip.
function compatibleNotes(raw: string): Record<string, unknown> | string {
  if (!portableNumbers(raw)) return raw;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return raw;
    const notes = value as Record<string, unknown>;
    if (notes.version !== undefined && notes.version !== 1) return raw;
    if (typeof notes.messageId !== 'number' || typeof notes.summary !== 'string' || !Array.isArray(notes.goals))
      return raw;
    return notes;
  } catch {
    return raw;
  }
}

function portableNumbers(raw: string) {
  const maxSafe = '9007199254740991';
  let index = 0;
  let string = false;
  let escaped = false;
  while (index < raw.length) {
    const byte = raw.charCodeAt(index);
    if (string) {
      if (escaped) escaped = false;
      else if (byte === 92) escaped = true;
      else if (byte === 34) string = false;
      index++;
      continue;
    }
    if (byte === 34) {
      string = true;
      index++;
      continue;
    }
    if (byte !== 45 && (byte < 48 || byte > 57)) {
      index++;
      continue;
    }
    if (byte === 45) index++;
    const start = index;
    while (index < raw.length && raw.charCodeAt(index) >= 48 && raw.charCodeAt(index) <= 57) index++;
    if (start === index) continue;
    if (raw[index] === '.' || raw[index] === 'e' || raw[index] === 'E') return false;
    const digits = raw.slice(start, index).replace(/^0+/, '');
    if (digits.length > maxSafe.length || (digits.length === maxSafe.length && digits > maxSafe)) return false;
  }
  return true;
}

export function postgres(pool: Pool, userId: string): ThreadStorage {
  return {
    async load(id) {
      const { rows } = await pool.query(
        "SELECT state,version,compression #>> '{}' AS compression FROM agent_inside_threads WHERE user_id=$1 AND thread_id=$2",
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
        ...(row.compression != null && { compression: compatibleNotes(String(row.compression)) }),
      };
    },
    async save(id, thread, added) {
      const { state, version, messages, compression } = thread;
      const args = [userId, id, state, compression == null ? null : JSON.stringify(compression)];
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
