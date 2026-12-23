import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent } from '@agent-inside/core';

const model = new MockLanguageModelV4({
  modelId: 'offline',
  async doGenerate({ prompt }) {
    const prior = prompt.slice(1, -1).map(m => m.content[0].text);
    const text = prior.length ? prior.join('/') : 'How many guests?';
    return {
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      warnings: [],
    };
  },
});
const agent = createAgent({ model });
function account() {
  const rows = new Map();
  return {
    storage: { withLock: (_, work) => work(), load: id => rows.get(id), save: (id, data) => rows.set(id, data) },
  };
}
const a = account(),
  b = account();
assert.equal((await agent.run('Private question')).threadId, undefined);
const [first, other] = await Promise.all([agent.run('Table', a), agent.run('Birthday', b)]);
const next = { threadId: first.threadId, question: 'Four' };
const calls = model.doGenerateCalls.length;
// A versioned registry can be empty on a worker handling a saved decision.
const empty = createAgent({ model, tools: {}, version: '1' });
await assert.rejects(empty.restore(first.threadId, a), /action/i);
await assert.rejects(empty.run({ approve: 'id', ...a }), /decision/i);
assert.equal((await agent.run(next, b)).finishReason, 'thread_conflict');
assert.equal(model.doGenerateCalls.length, calls);
assert.equal((await agent.run(next, a)).text, 'Table/How many guests?');
assert.equal((await agent.run({ ...next, threadId: other.threadId }, b)).text, 'Birthday/How many guests?');

const seeded = await agent.run('Table', { ...a, prior: [['Earlier', 'Private']] });
assert.equal(seeded.text, 'Earlier/Private');
assert.equal((await agent.run({ threadId: seeded.threadId, question: 'Four' }, a)).text, 'Table/Earlier/Private');

const lengths = [];
const limited = createAgent({
  model: {
    async doGenerate({ prompt }) {
      lengths.push(prompt.length);
      return { content: [{ type: 'text', text: '🪑'.repeat(1024) }] };
    },
  },
});
let id;
for (let i = 0; i < 8; i++) {
  const question = 'table ' + i;
  const result = await limited.run(id ? { threadId: id, question } : question, a);
  assert.equal(result.finishReason, 'completed');
  id = result.threadId;
}
assert.equal(lengths.at(-1), 8); // system + three complete pairs + current question

// A malformed stored row must never fall back to a new stateless model call.
const corrupt = {
  storage: {
    withLock: (_, work) => work(),
    load: () => JSON.stringify({ history: [['question', '\ud800']] }),
    save: () => assert.fail('Must not replace a corrupt row'),
  },
};
const previous = model.doGenerateCalls.length;
assert.equal((await agent.run({ threadId: 'saved', question: 'hello' }, corrupt)).finishReason, 'error');
assert.equal(model.doGenerateCalls.length, previous);
