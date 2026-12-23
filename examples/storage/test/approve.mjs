import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bookingTools } from '../../../test/booking.ts';
import { sqliteStorage } from '../sqlite.ts';

const [file, scope, actionId] = process.argv.slice(2);
const url = process.env.TEST_REDIS_URL;
const db = url ? await (await import('redis')).createClient({ url }).connect() : new DatabaseSync(file);
try {
  const storage = url
    ? (await import('@agent-inside/core/redis')).redisStorage(db, { prefix: 'agent-inside:' + scope })
    : sqliteStorage(db, scope);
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
  if (url) db.destroy();
  else db.close();
}
