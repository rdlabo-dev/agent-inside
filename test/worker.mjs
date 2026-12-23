import { DatabaseSync } from 'node:sqlite';
import { MockLanguageModelV4 } from 'ai/test';
import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { bookingTools } from './booking.ts';

const [dir, mode, id, actionId] = process.argv.slice(2);
const db = new DatabaseSync(dir + '/app.db');
// Keep the exclusive lock separate so every snapshot commits before dispatch.
const lock = new DatabaseSync(dir + '/lock.db', { timeout: 5000 });
const storage = {
  async withLock(_, work) {
    lock.exec('BEGIN IMMEDIATE');
    try {
      return await work();
    } finally {
      lock.exec('ROLLBACK');
    }
  },
  async load(key) {
    return db.prepare('SELECT body FROM chats WHERE id=?').get(key)?.body;
  },
  async save(key, body) {
    if (mode === 'before-save') process.exit(85);
    db.prepare('INSERT OR REPLACE INTO chats VALUES (?,?)').run(key, body);
    if (mode === 'after-save') process.exit(85);
  },
};
function confirmation(guests) {
  return { status: 'completed', text: 'Booking updated for ' + guests };
}
let currentReads = 0,
  reviews = 0;
const context = {
  canChange: !mode.endsWith('revoked'),
  current() {
    currentReads++;
    return db.prepare('SELECT version, guests FROM booking ORDER BY version DESC LIMIT 1').get();
  },
  change(guests, revision, key) {
    db.exec('INSERT INTO attempts DEFAULT VALUES');
    if (mode === 'cancelled') db.prepare('INSERT INTO cancelled VALUES (?)').run(key);
    if (mode === 'unconfirmed' || mode === 'cancelled') process.exit(86);
    assert.ok(this.canChange && ['approve', 'lost'].includes(mode));
    const row = db
      .prepare(
        `INSERT INTO booking SELECT version+1,?,? FROM booking
      WHERE version=? AND version=(SELECT MAX(version) FROM booking) AND ? BETWEEN 1 AND 4`,
      )
      .run(guests, key, revision, guests);
    if (!row.changes) return { status: 'version_conflict' };
    if (mode === 'lost') process.exit(86);
    return confirmation(guests);
  },
};

const script = mode === 'ask' ? JSON.parse(actionId) : null;
let step = 0;
const model = new MockLanguageModelV4({
  modelId: 'offline',
  async doGenerate({ prompt, tools }) {
    assert.ok(script);
    if (!tools) {
      reviews++;
      const reject = script.correction && JSON.parse(prompt.at(-1).content[0].text).proposal.answer === script.reply;
      return {
        content: [{ type: 'text', text: reject ? 'intent' : 'accept' }],
        finishReason: { unified: 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    }
    if (script.absent) assert.ok(!JSON.stringify(prompt).includes(script.absent));
    if (script.prior) assert.ok(JSON.stringify(prompt).includes(script.prior), JSON.stringify(prompt));
    const compare = script.compare && step < 4;
    const toolName = compare ? 'tables' : step === (script.compare ? 4 : 0) ? script.tool : null;
    step++;
    if (script.compare && step === 5)
      assert.deepEqual(
        tools.map(t => t.name),
        ['update'],
      );
    else if (toolName)
      assert.ok(
        tools.some(t => t.name === toolName),
        JSON.stringify(tools),
      );
    const value = prompt.at(-1).content[0].output?.value;
    const part = toolName
      ? {
          type: 'tool-call',
          toolCallId: crypto.randomUUID(),
          toolName,
          input: JSON.stringify(compare ? { guests: step } : script.args),
        }
      : {
          type: 'text',
          text:
            script.correction && step > 2
              ? script.correction
              : (script.reply ?? JSON.stringify(script.priceOnly ? value.totalJPY : value)),
        };
    return {
      content: [part],
      finishReason: { unified: toolName ? 'tool-calls' : 'stop' },
      usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
      warnings: [],
    };
  },
});
const agent = createAgent({ model, tools: bookingTools, version: 'booking-v1' });

async function request() {
  if (script) {
    const result = await agent.run(id ? { threadId: id, question: script.question } : script.question, {
      context,
      storage,
      approvalTimeoutMs: script.approvalTimeoutMs,
    });
    assert.equal(result.actionStatus, undefined);
    if (script.compare) {
      const change = script.tool === 'update';
      assert.deepEqual([step, reviews, currentReads], [5, change ? 5 : 4, change ? 1 : 0]);
      if (!change) {
        assert.equal(result.finishReason, 'max_steps');
        assert.equal(result.text, null);
        return [result.threadId, result.finishReason];
      }
    }
    if (result.finishReason === 'pending') return [result.threadId, result.actionId, result.changes];
    assert.equal(result.finishReason, 'completed', JSON.stringify(result));
    return [result.threadId, script.reply ? result.text : JSON.parse(result.text)];
  }
  if (mode.startsWith('restore')) {
    const state = await agent.restore(id, { context, storage });
    if (state.actionStatus === 'completed') {
      assert.equal(state.text, 'Booking updated for 4');
      assert.equal(db.prepare('SELECT guests FROM booking WHERE receipt=?').get(state.actionId).guests, 4);
    }
    if (state.finishReason === 'pending') return [state.actionId, state.changes];
    return state.actionStatus ?? (state.finishReason === 'completed' ? null : state.finishReason);
  }
  assert.ok(
    [
      'approve',
      'decline',
      'revoked',
      'stale',
      'before-save',
      'after-save',
      'unconfirmed',
      'cancelled',
      'lost',
    ].includes(mode),
  );
  const result = await agent.run({
    ...(mode === 'decline' ? { reject: actionId } : { approve: actionId }),
    context,
    storage,
  });
  if (mode === 'revoked' || mode === 'stale') {
    assert.ok(!result.actionStatus && result.finishReason === 'thread_conflict', JSON.stringify(result));
    return 'blocked';
  }
  if (result.finishReason === 'pending') return [result.actionId, result.changes];
  assert.equal(result.finishReason, 'completed', JSON.stringify(result));
  return result.actionStatus;
}
console.log(JSON.stringify(await request()));
