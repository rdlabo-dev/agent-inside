import { capture } from './turn.mjs';
import { DatabaseSync } from 'node:sqlite';
import { MockLanguageModelV4 } from 'ai/test';
import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { bookingTools } from './booking.ts';

const [dir, mode, id, actionId] = process.argv.slice(2);
const db = new DatabaseSync(dir + '/app.db');
db.exec('PRAGMA busy_timeout=5000');
const storage = {
  async load(key) {
    return db.prepare('SELECT body AS state,version FROM chats WHERE id=?').get(key);
  },
  async save(key, body, version) {
    if (mode === 'before-save') process.exit(85);
    const write =
      version === 0
        ? db.prepare('INSERT INTO chats VALUES (?,?,1) ON CONFLICT(id) DO NOTHING').run(key, body)
        : db.prepare('UPDATE chats SET body=?,version=version+1 WHERE id=? AND version=?').run(body, key, version);
    if (mode === 'after-save') process.exit(85);
    return write.changes === 1;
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
const { logger, turn } = capture();
const agent = createAgent({ logger, model, tools: bookingTools, version: 'booking-v1' });

async function request() {
  if (script) {
    const run = agent.run(script.question, {
      threadId: id || undefined,
      context,
      storage,
      approvalTimeoutMs: script.approvalTimeoutMs,
    });
    if (script.compare && script.tool !== 'update') {
      await assert.rejects(run, Error);
      assert.deepEqual([step, reviews, currentReads], [5, 4, 0]);
      return [id, turn.finishReason];
    }
    const result = await run;
    if (script.compare) assert.deepEqual([step, reviews, currentReads], [5, 5, 1]);
    if (result.status === 'pending') return [result.threadId, result.actionId, result.changes];
    assert.equal(result.status, 'completed', JSON.stringify(result));
    return [result.threadId, script.reply ? result.output : JSON.parse(result.output)];
  }
  if (mode.startsWith('restore')) {
    const run = agent.restore(id, { context, storage });
    if (mode === 'restore-revoked') {
      await assert.rejects(run, Error);
      return turn.finishReason;
    }
    const state = await run;
    if (state.status === 'completed') {
      assert.deepEqual(state.history.at(-1), { role: 'assistant', content: state.output });
      return state.output;
    }
    if (state.status === 'executed') {
      assert.equal(state.output, 'Booking updated for 4');
      assert.equal(db.prepare('SELECT guests FROM booking WHERE receipt=?').get(state.actionId).guests, 4);
    }
    if (state.status === 'pending') {
      assert.equal(state.history.at(-1).role, 'user');
      assert.ok(state.history.at(-1).content);
      return [state.actionId, state.changes];
    }
    return state.status;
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
  const run = agent.run({
    actionId,
    action: mode === 'decline' ? 'reject' : 'approve',
    context,
    storage,
  });
  if (mode === 'revoked' || mode === 'stale') {
    await assert.rejects(run, Error);
    assert.equal(turn.finishReason, 'thread_conflict');
    return 'blocked';
  }
  const result = await run.catch(error => {
    if (mode === 'approve' && error.reason === 'thread_conflict') return { status: 'conflict' };
    throw error;
  });
  if (result.status === 'pending') return [result.actionId, result.changes];
  return result.status;
}
console.log(JSON.stringify(await request()));
