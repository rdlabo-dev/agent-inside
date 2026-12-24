import { Pool } from 'pg';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { AgentError } from '@agent-inside/core';
import { bookingTools } from '../../../../test/booking.ts';
import { postgres } from '../dist/assistant/postgres.js';
import { invoke } from './invoke.mjs';

const url = process.env.DEMO_DATABASE_URL;
assert.ok(url, 'Set DEMO_DATABASE_URL to a test database');
const pool = new Pool({ connectionString: url, allowExitOnIdle: true });
const [mode, id, action, approved] = process.argv.slice(2);
const owner = mode ? process.env.TEST_OWNER : crypto.randomUUID();
function open() {
  return postgres(pool, owner);
}
const run = promisify(execFile);
function worker(...args) {
  return run(process.execPath, [fileURLToPath(import.meta.url), ...args], {
    env: { ...process.env, TEST_OWNER: owner },
    timeout: 30000,
  });
}

const writes = [];
const context = {
  canChange: true,
  current: () => ({ version: 1, guests: 2 }),
  change(guests, revision, key) {
    writes.push(key);
    return { status: 'completed', text: 'Updated' };
  },
};
const { update } = bookingTools;
if (mode === 'decision') {
  let result;
  try {
    result = await update({
      actionId: action,
      action: approved === 'true' ? 'approve' : 'reject',
      context,
      storage: open(),
    });
  } catch (error) {
    assert.ok(error instanceof AgentError);
    assert.equal(error.reason, 'thread_conflict');
    result = { conflict: true };
  }
  console.log(JSON.stringify({ ...result, writes }));
} else if (mode === 'chat') {
  const body = { question: 'again', threadId: id };
  assert.equal((await invoke('/chat', process.env.DEMO_CHAT_WEST, body)).status, 409);
  const reply = await invoke('/chat', process.env.DEMO_CHAT_EAST, body);
  if (reply.status === 409) {
    assert.equal(JSON.parse(reply.content).error, 'thread_conflict');
    console.log('conflict');
  } else assert.equal(JSON.parse(reply.content).output, 'red: 12 bottles');
} else {
  process.env.DEMO_CHAT_EAST = crypto.randomUUID();
  process.env.DEMO_CHAT_WEST = crypto.randomUUID();
  const first = await invoke('/chat', process.env.DEMO_CHAT_EAST, { question: 'red' });
  const chatId = JSON.parse(first.content).threadId;
  assert.ok(chatId);
  // A stale turn must conflict rather than overwrite another answer.
  const cold = () => worker('chat', chatId);
  const results = await Promise.all([cold(), cold()]);
  const conflicts = results.filter(r => r.stdout.includes('conflict')).length;
  assert.ok(conflicts <= 1);
  const east = postgres(pool, 'east');
  const snapshot = await east.load(chatId);
  assert.deepEqual(
    JSON.parse(snapshot.state).history.map(([question]) => question),
    ['red', 'again', 'again'].slice(0, 3 - conflicts),
  );

  const propose = () => update({ guests: 4 }, { context, storage: open() });
  for (const approveBoth of [true, false]) {
    const { threadId, actionId } = await propose();
    const decide = async yes => {
      const { stdout } = await worker('decision', threadId, actionId, String(yes));
      return JSON.parse(stdout);
    };
    const [yes, other] = await Promise.all([decide(true), decide(approveBoth)]);
    const attempts = [...yes.writes, ...other.writes];
    if (approveBoth) {
      assert.ok([yes, other].some(r => r.status === 'executed'));
      assert.ok([yes, other].every(r => r.status === 'executed' || r.conflict));
      assert.deepEqual(attempts, [actionId]);
    } else if (yes.status === 'executed') {
      assert.equal(other.conflict, true);
      assert.deepEqual(attempts, [actionId]);
    } else {
      assert.equal(yes.conflict, true);
      assert.equal(other.status, 'rejected');
      assert.deepEqual(attempts, []);
    }
  }

  const { threadId, actionId } = await propose();
  const decision = { actionId, action: 'approve' };
  const failing = {
    ...open(),
    async save() {
      throw new Error('save failed');
    },
  };
  await assert.rejects(update({ ...decision, context, storage: failing }), /save failed/);
  assert.ok(!writes.includes(actionId));
  assert.equal((await update.restore(threadId, { context, storage: open() })).actionId, actionId);

  // A failure after a committed claim must not roll it back.
  const db = open();
  const interrupted = {
    ...db,
    async save(key, body, version) {
      assert.ok(await db.save(key, body, version));
      throw new Error('lost acknowledgement');
    },
  };
  await assert.rejects(update({ ...decision, context, storage: interrupted }), /lost acknowledgement/);
  await assert.rejects(update({ ...decision, context, storage: open() }), Error);
  assert.equal((await update.restore(threadId, { context, storage: open() })).status, 'outcome_unknown');
  assert.ok(!writes.includes(actionId));
}
