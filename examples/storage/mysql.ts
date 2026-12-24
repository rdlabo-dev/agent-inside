import type { ThreadStorage } from '@agent-inside/core';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

// Pass a pool on the primary with autocommit enabled.
export function mysqlStorage(pool: Pool, scope: string): ThreadStorage {
  return {
    async load(id) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT state,version,active_ids,compression FROM threads WHERE scope=? AND id=?',
        [scope, id],
      );
      const row = rows[0];
      if (!row) return;
      const [messages] = await pool.execute<RowDataPacket[]>(
        "SELECT message_id AS messageId,role,content FROM messages WHERE scope=? AND id=? AND message_id IN (SELECT mid FROM JSON_TABLE(?, '$[*]' COLUMNS(mid BIGINT PATH '$')) AS ids) ORDER BY message_id",
        [scope, id, JSON.stringify(row.active_ids)],
      );
      return {
        state: row.state,
        version: row.version,
        messages: messages.map(m => ({ messageId: Number(m.messageId), role: m.role, content: m.content })),
        lastSavedMessageId: Number(messages.at(-1)?.messageId ?? 0),
        ...(row.compression && { compression: row.compression }),
      };
    },
    async save(id, { state, version, messages, lastSavedMessageId, compression }) {
      const ids = JSON.stringify(messages.map(m => m.messageId));
      const notes = compression ? JSON.stringify(compression) : null;
      const db = await pool.getConnection();
      try {
        await db.beginTransaction();
        if (version === 0) {
          try {
            await db.execute(
              'INSERT INTO threads (scope,id,state,active_ids,compression,version) VALUES (?,?,?,?,?,1)',
              [scope, id, state, ids, notes],
            );
          } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY')) throw error;
            await db.rollback();
            return false;
          }
        } else {
          const [result] = await db.execute<ResultSetHeader>(
            'UPDATE threads SET state=?,active_ids=?,compression=?,version=version+1 WHERE scope=? AND id=? AND version=?',
            [state, ids, notes, scope, id, version],
          );
          if (result.affectedRows !== 1) {
            await db.rollback();
            return false;
          }
        }
        for (const m of messages)
          if (m.messageId > lastSavedMessageId)
            await db.execute('INSERT INTO messages (scope,id,message_id,role,content) VALUES (?,?,?,?,?)', [
              scope,
              id,
              m.messageId,
              m.role,
              m.content,
            ]);
        await db.commit();
        return true;
      } catch (error) {
        await db.rollback();
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
