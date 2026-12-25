import { createAgent } from '@agent-inside/core';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sqliteStorage } from '../sqlite.ts';

const [file, scope, threadId, expected] = process.argv.slice(2);
const options = { prefix: 'agent-inside:' + scope };
async function open() {
  if (process.env.TEST_MYSQL_URL) {
    const { createPool } = await import('mysql2/promise');
    const { mysqlStorage } = await import('../mysql.ts');
    const db = createPool(process.env.TEST_MYSQL_URL);
    return { storage: mysqlStorage(db, scope), close: () => db.end() };
  }
  if (process.env.TEST_POSTGRES_URL) {
    const { Pool } = await import('pg');
    const { postgres } = await import('../../typescript/serverless-nestjs/src/assistant/postgres.ts');
    const db = new Pool({ connectionString: process.env.TEST_POSTGRES_URL });
    return { storage: postgres(db, scope), close: () => db.end() };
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
  return { storage: sqliteStorage(db, scope), close: () => db.close() };
}

const { storage, close } = await open();
try {
  const loaded = (await storage.load(threadId)).compression;
  if (expected === 'object') {
    assert.ok(typeof loaded === 'object' && loaded !== null && 'messageId' in loaded);
  } else {
    assert.equal(loaded, expected);
    const chat = createAgent({
      model: {
        async doGenerate() {
          return { content: [{ type: 'text', text: 'OK' }] };
        },
      },
    });
    assert.equal((await chat.run('next', { storage, threadId })).output, 'OK');
    assert.equal((await storage.load(threadId)).compression, expected);
  }
} finally {
  await close();
}
