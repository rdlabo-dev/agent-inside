import { createAgent } from '@agent-inside/core';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bookingTools } from '../../../test/booking.ts';
import { sqliteStorage } from '../sqlite.ts';

const [file, scope, actionId, threadId] = process.argv.slice(2);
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
  const chat = createAgent({
    model: {
      async doGenerate({ prompt }) {
        const text = prompt.at(-1).content[0].text.startsWith('{')
          ? JSON.stringify({ summary: 'Earlier', goals: [] })
          : 'Updated chat';
        return { content: [{ type: 'text', text }] };
      },
    },
  });
  if (file !== '-') {
    const saved = await chat.restore(threadId, { storage });
    assert.ok(saved.history.some(m => m.content === 'b'.repeat(9000) + '\0only if free'));
  }
  if ((await storage.load(threadId)).version === 2) await chat.run('next', { storage, threadId });
  const context = {
    canChange: true,
    current: () => ({ version: 1, guests: 2 }),
    change() {
      console.log('write');
      return { status: 'completed', text: 'Updated' };
    },
  };
  const result = await bookingTools.update({ actionId, action: 'approve', context, storage });
  assert.equal(result.status, 'executed');
} finally {
  await close();
}
