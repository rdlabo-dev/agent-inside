import type { ThreadStorage } from '@agent-inside/core';
import { compatibleNotes } from './notes.ts';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

// Pass a pool on the primary with autocommit enabled.
export function mysqlStorage(pool: Pool, userId: string): ThreadStorage {
  return {
    async load(id) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT state,version,JSON_UNQUOTE(JSON_EXTRACT(compression, '$')) AS compression FROM agent_inside_threads WHERE user_id=? AND thread_id=?",
        [userId, id],
      );
      const row = rows[0];
      if (!row) return;
      const [messages] = await pool.execute<RowDataPacket[]>(
        'SELECT message_id AS messageId,role,content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=? AND thread_id=? AND added_version<=? AND (removed_version IS NULL OR removed_version>?) ORDER BY message_id',
        [userId, id, row.version, row.version],
      );
      return {
        state: row.state,
        version: row.version,
        messages: messages.map(m => ({ messageId: Number(m.messageId), role: m.role, content: m.content })),
        ...(row.compression != null && { compression: compatibleNotes(String(row.compression)) }),
      };
    },
    async save(id, thread, added) {
      const { state, version, messages, compression } = thread;
      const ids = JSON.stringify(messages.map(m => m.messageId));
      const notes = compression == null ? null : JSON.stringify(compression);
      const db = await pool.getConnection();
      try {
        await db.beginTransaction();
        if (version === 0) {
          try {
            await db.execute(
              'INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES (?,?,?,?,1)',
              [userId, id, state, notes],
            );
          } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY')) throw error;
            await db.rollback();
            return false;
          }
        } else {
          const [result] = await db.execute<ResultSetHeader>(
            'UPDATE agent_inside_threads SET state=?,compression=?,version=version+1 WHERE user_id=? AND thread_id=? AND version=?',
            [state, notes, userId, id, version],
          );
          if (result.affectedRows !== 1) {
            await db.rollback();
            return false;
          }
        }
        await db.execute(
          "UPDATE agent_inside_messages SET removed_version=? WHERE thread_id=? AND removed_version IS NULL AND message_id NOT IN (SELECT mid FROM JSON_TABLE(?, '$[*]' COLUMNS(mid BIGINT PATH '$')) AS ids)",
          [version + 1, id, ids],
        );
        for (const m of added)
          await db.execute(
            'INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES (?,?,?,?,?)',
            [id, m.messageId, m.role, m.content, version + 1],
          );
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
