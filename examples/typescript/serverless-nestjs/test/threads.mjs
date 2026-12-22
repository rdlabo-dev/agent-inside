import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createAgent } from '@agent-inside/core';
import { bookingTools } from '../../../../test/booking.ts';
import { postgres } from '../dist/assistant/postgres.js';
import { invoke } from './invoke.mjs';

const url = process.env.DEMO_DATABASE_URL;
assert.ok(url, 'Set DEMO_DATABASE_URL to a test database');
const [mode, id, action, approved] = process.argv.slice(2);
const owner = mode ? process.env.TEST_OWNER : crypto.randomUUID();
function open() {
  return postgres(url, owner);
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
function agent(storage = open()) {
  return createAgent({ tools: bookingTools, version: '1', storage });
}

if (mode === 'decision') {
  const result = await agent()
    .thread({ id })
    .resume({ actionId: action, approved: approved === 'true' }, { context });
  console.log(JSON.stringify({ ...result, writes }));
} else if (mode === 'chat') {
  const body = { question: 'again', threadId: id };
  assert.equal((await invoke('/chat', process.env.DEMO_CHAT_WEST, body)).status, 409);
  const reply = await invoke('/chat', process.env.DEMO_CHAT_EAST, body);
  assert.equal(JSON.parse(reply.content).text, 'red: 12 bottles');
} else {
  process.env.DEMO_CHAT_EAST = crypto.randomUUID();
  process.env.DEMO_CHAT_WEST = crypto.randomUUID();
  const first = await invoke('/chat', process.env.DEMO_CHAT_EAST, { question: 'red' });
  const chatId = JSON.parse(first.content).threadId;
  assert.ok(chatId);
  // Two cold Lambdas must each see the original SKU and preserve both turns.
  const cold = () => worker('chat', chatId);
  await Promise.all([cold(), cold()]);
  const east = postgres(url, 'east');
  const snapshot = await east.withLock(chatId, () => east.load(chatId));
  assert.deepEqual(
    JSON.parse(snapshot).history.map(([question]) => question),
    ['red', 'again', 'again'],
  );

  const propose = () => agent().run({ name: 'update', args: { guests: 4 } }, { context });
  for (const approveBoth of [true, false]) {
    const { threadId, actionId } = await propose();
    const decide = async yes => {
      const { stdout } = await worker('decision', threadId, actionId, String(yes));
      return JSON.parse(stdout);
    };
    const [yes, other] = await Promise.all([decide(true), decide(approveBoth)]);
    const attempts = [...yes.writes, ...other.writes];
    if (approveBoth) {
      assert.equal(yes.actionStatus, 'completed');
      assert.equal(other.actionStatus, 'completed');
      assert.deepEqual(attempts, [actionId]);
    } else if (yes.actionStatus === 'completed') {
      assert.equal(other.finishReason, 'thread_conflict');
      assert.deepEqual(attempts, [actionId]);
    } else {
      assert.equal(yes.finishReason, 'thread_conflict');
      assert.equal(other.actionStatus, 'declined');
      assert.deepEqual(attempts, []);
    }
  }

  const { threadId, actionId } = await propose();
  const decision = { actionId, approved: true };
  const failing = {
    ...open(),
    async save() {
      throw new Error('save failed');
    },
  };
  await assert.rejects(agent(failing).thread({ id: threadId }).resume(decision, { context }), /save failed/);
  assert.ok(!writes.includes(actionId));
  assert.equal((await agent().thread({ id: threadId }).restore({ context })).actionId, actionId);

  // A failure after a committed claim must not roll it back.
  const db = open();
  const interrupted = {
    ...db,
    async save(key, body) {
      await db.save(key, body);
      throw new Error('lost acknowledgement');
    },
  };
  await assert.rejects(
    agent(interrupted).thread({ id: threadId }).resume(decision, { context }),
    /lost acknowledgement/,
  );
  const reopened = agent().thread({ id: threadId });
  assert.equal((await reopened.resume(decision, { context })).finishReason, 'thread_conflict');
  assert.equal(
    (await reopened.restore({ context: { ...context, receipt: () => 'unknown' } })).finishReason,
    'outcome_unknown',
  );
  assert.ok(!writes.includes(actionId));
}
