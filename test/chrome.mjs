import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { chromeAI } from '@agent-inside/core/chrome';
import { tables, calls } from './tools.ts';

const proposal = { name: 'tables', arguments: { guests: 4 } };
const replies = [proposal, 'accept', { answer: '19:00' }];
const sessions = [];
globalThis.LanguageModel = {
  async availability() {
    return 'available';
  },
  async create({ initialPrompts }) {
    const session = {
      initialPrompts,
      contextUsage: 10,
      async measureContextUsage() {
        return 8;
      },
      async prompt(input, options) {
        assert.equal(this.used, undefined);
        this.used = true;
        this.input = input;
        this.constraint = options.responseConstraint;
        this.contextUsage += 11;
        const reply = replies.shift();
        return JSON.stringify(typeof reply === 'function' ? reply(this, options) : reply);
      },
      destroy() {
        this.closed = true;
      },
    };
    sessions.push(session);
    return session;
  },
};
const model = await chromeAI();
const agent = createAgent({ model, tools: { tables } });
const result = await agent.run('Four guests tonight?', { tokenBudget: 12000 });
assert.equal(result.text, '19:00');
assert.deepEqual(calls, [4]);
assert.equal(result.totalTokens, 63);
assert.ok(sessions[1].constraint.enum.includes('accept'));
assert.match(sessions[2].input, /19:00/);
assert.doesNotMatch(sessions[2].input, /privateNote/);
assert.equal(sessions.length, 3);
for (const invalid of [[proposal, proposal], { ...proposal, answer: 'done' }]) {
  replies.push(invalid);
  await assert.rejects(agent.run('Two guests?'), /Invalid Chrome proposal/);
  assert.deepEqual(calls, [4]);
}
assert.ok(sessions.every(s => s.closed));

// Never spend a second inference on a budgeted run when Chrome cannot account for the first.
replies.push(session => {
  session.contextUsage = undefined;
  return proposal;
});
const limited = await agent.run('Four guests?', { tokenBudget: 12000 });
assert.equal(limited.finishReason, 'limit');
assert.deepEqual(calls, [4]);

const controller = new AbortController();
replies.push((session, options) => {
  controller.abort();
  assert.ok(options.signal.aborted);
  return proposal;
});
await assert.rejects(
  model.doGenerate({ prompt: [{ role: 'system', content: 'test' }], abortSignal: controller.signal }),
  { name: 'AbortError' },
);
assert.ok(sessions.at(-1).closed);

// A rejected proposal must never become an executed lookup, even after a correction.
replies.push({ ...proposal, arguments: { guests: 6 } }, 'arguments', proposal, 'accept', { answer: '19:00' });
const corrected = await agent.run('Four guests tonight?');
assert.equal(corrected.text, '19:00');
assert.deepEqual(calls, [4, 4]);
