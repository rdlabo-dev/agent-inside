import type { ThreadStorage } from '@agent-inside/core';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Client } from 'pg';

const session = new AsyncLocalStorage<Client>();

// One dedicated PostgreSQL session per turn. Closing it releases the lock.
// Each save commits before returning, even if a later step fails.
export function postgres(connectionString: string, owner: string): ThreadStorage {
  return {
    prefix: '', // The dedicated table uses a UUID column.
    async withLock(id, work) {
      const client = new Client({ connectionString, connectionTimeoutMillis: 5000, lock_timeout: 10000 });
      client.on('error', error => console.error('Thread connection lost', error.message));
      try {
        await client.connect();
        await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [owner + ':' + id]);
        return await session.run(client, work);
      } finally {
        await client.end();
      }
    },
    async load(id) {
      const { rows } = await session
        .getStore()!
        .query('SELECT body FROM inventory_threads WHERE owner=$1 AND id=$2', [owner, id]);
      return rows[0]?.body;
    },
    async save(id, body) {
      await session
        .getStore()!
        .query(
          'INSERT INTO inventory_threads (owner,id,body) VALUES ($1,$2,$3) ON CONFLICT (owner,id) DO UPDATE SET body=excluded.body',
          [owner, id, body],
        );
    },
  };
}
