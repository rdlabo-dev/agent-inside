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
const thread = createAgent({ model }).thread();
const [first, second] = await Promise.all([thread.run('Table'), thread.run('Four')]);
assert.equal(first.threadId, thread.id);
assert.equal(second.text, 'Table/How many guests?');

// Supplying storage alone must not retain one-off reads.
const rows = new Map();
const stored = createAgent({
  model,
  storage: {
    withLock: (_, work) => work(),
    load: id => rows.get(id),
    save: (id, data) => rows.set(id, data),
  },
});
const single = await stored.run('Private question');
assert.equal(single.threadId, undefined);
assert.equal(rows.size, 0);
const started = await stored.thread().run('Table');
assert.ok(rows.has(started.threadId));
assert.equal((await stored.thread({ id: started.threadId }).run('Four')).text, 'Table/How many guests?');

const lengths = [];
const limited = createAgent({
  model: {
    async doGenerate({ prompt }) {
      lengths.push(prompt.length);
      return { content: [{ type: 'text', text: '🪑'.repeat(1024) }] };
    },
  },
}).thread();
for (let i = 0; i < 8; i++) assert.equal((await limited.run('table ' + i)).finishReason, 'completed');
assert.equal(lengths.at(-1), 8); // system + three complete pairs + current question

// A malformed stored row must never fall back to a new stateless model call.
const corrupt = createAgent({
  model,
  storage: {
    withLock: (_, work) => work(),
    load: () => JSON.stringify({ history: [['question', '\ud800']] }),
    save: () => assert.fail('Must not replace a corrupt row'),
  },
});
const previous = model.doGenerateCalls.length;
assert.equal((await corrupt.thread({ id: 'saved' }).run('hello')).finishReason, 'error');
assert.equal(model.doGenerateCalls.length, previous);
