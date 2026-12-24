import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bookingTools } from '../../../test/booking.ts';
import { sqliteStorage } from '@agent-inside/core/sqlite';

const [file, scope, actionId] = process.argv.slice(2);
const options = { prefix: 'agent-inside:' + scope };
async function open() {
  if (process.env.TEST_MYSQL_URL) {
    const { createPool } = await import('mysql2/promise');
    const { mysqlStorage } = await import('@agent-inside/core/mysql');
    const db = createPool(process.env.TEST_MYSQL_URL);
    return { storage: mysqlStorage(db, options), close: () => db.end() };
  }
  if (process.env.TEST_POSTGRES_URL) {
    const { Pool } = await import('pg');
    const { postgresStorage } = await import('@agent-inside/core/postgres');
    const db = new Pool({ connectionString: process.env.TEST_POSTGRES_URL });
    return { storage: postgresStorage(db, options), close: () => db.end() };
  }
  if (process.env.TEST_REDIS_URL) {
    const { createClient } = await import('redis');
    const { redisStorage } = await import('@agent-inside/core/redis');
    const client = createClient({ url: process.env.TEST_REDIS_URL });
    client.on('error', error => console.error('Redis client error', error.message));
    await client.connect();
    return { storage: redisStorage(client, options), close: () => client.destroy() };
  }
  const db = new DatabaseSync(file);
  return { storage: sqliteStorage(db, options), close: () => db.close() };
}

const { storage, close } = await open();
try {
  const context = {
    canChange: true,
    current: () => ({ version: 1, guests: 2 }),
    change() {
      console.log('write');
      return { status: 'completed', text: 'Updated' };
    },
  };
  try {
    const result = await bookingTools.update({ actionId, action: 'approve', context, storage });
    assert.equal(result.status, 'executed');
  } catch (error) {
    if (error.message !== 'Thread busy') throw error;
    console.log('busy');
  }
} finally {
  await close();
}
