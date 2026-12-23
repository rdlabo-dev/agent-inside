import type { ThreadStorage } from '@agent-inside/core';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createConnection, type Connection, type ConnectionOptions, type RowDataPacket } from 'mysql2/promise';

const session = new AsyncLocalStorage<Connection>();

export function mysqlStorage(config: ConnectionOptions, scope: string): ThreadStorage {
  return {
    prefix: 'agent-inside:' + scope,
    async withLock(key, work) {
      const db = await createConnection({ ...config, charset: 'utf8mb4' });
      try {
        await db.query('SET autocommit = 1');
        // MySQL lock names have a 64-character limit.
        const [rows] = await db.execute<RowDataPacket[]>('SELECT GET_LOCK(SHA2(?, 256), 10) AS acquired', [key]);
        if (rows[0].acquired !== 1) throw new Error('Thread lock unavailable');
        return await session.run(db, work);
      } finally {
        await db.end(); // Closing the dedicated connection releases its lock.
      }
    },
    async load(key) {
      const [rows] = await session.getStore()!.execute<RowDataPacket[]>('SELECT body FROM threads WHERE id = ?', [key]);
      return rows[0]?.body;
    },
    async save(key, data) {
      await session
        .getStore()!
        .execute('INSERT INTO threads (id, body) VALUES (?, ?) ON DUPLICATE KEY UPDATE body = ?', [key, data, data]);
    },
  };
}
