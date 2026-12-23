import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent, memoryStorage } from '@agent-inside/core';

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
const a = { storage: memoryStorage() };
const b = { storage: memoryStorage() };

// A failed turn releases its queue, without blocking unrelated threads.
const order = [];
const failed = a.storage.withLock('one', async () => {
  order.push('start');
  await a.storage.withLock('two', async () => order.push('other'));
  throw new Error('failed');
});
const next = a.storage.withLock('one', async () => order.push('next'));
await assert.rejects(failed, /failed/);
await next;
assert.deepEqual(order, ['start', 'other', 'next']);

assert.deepEqual(await agent.run('Private question'), { status: 'completed', output: 'How many guests?' });
const [first, other] = await Promise.all([agent.run('Table', a), agent.run('Birthday', b)]);
const { threadId } = first;
assert.equal(typeof (await a.storage.load('agent-inside:' + threadId)), 'string');
for (const prefix of ['restaurant', '']) {
  const keys = [];
  let snapshot;
  const storage = {
    prefix,
    withLock(key, work) {
      keys.push(key);
      return work();
    },
    async load(key) {
      keys.push(key);
    },
    async save(key, value) {
      keys.push(key);
      snapshot = value;
    },
  };
  const saved = await agent.run('Table', { storage });
  const key = prefix ? prefix + ':' + saved.threadId : saved.threadId;
  assert.deepEqual(keys, [key, key, key]);
  assert.equal(JSON.parse(snapshot).id, saved.threadId);
}
const calls = model.doGenerateCalls.length;
await assert.rejects(agent.run({ threadId, question: 'Four' }, a), TypeError);
await assert.rejects(agent.run('Four', Object.assign(Object.create({ threadId }), a)), TypeError);
await assert.rejects(agent.run('Four', { threadId: null, ...a }), TypeError);
// A versioned registry can be empty on a worker handling a saved decision.
const empty = createAgent({ model, tools: {}, version: '1' });
await assert.rejects(empty.restore(first.threadId, a), { reason: 'thread_conflict' });
await assert.rejects(empty.run({ actionId: 'id', action: 'approve', ...a }), /decision/i);
await assert.rejects(agent.run('Four', { threadId, ...b }), {
  name: 'AgentError',
  reason: 'thread_conflict',
  message: /Restore/,
});
const restored = await agent.restore(threadId, a);
assert.deepEqual(restored, {
  ...first,
  history: [
    { role: 'user', content: 'Table' },
    { role: 'assistant', content: 'How many guests?' },
  ],
});
await assert.rejects(agent.restore(threadId, b), { reason: 'thread_conflict' });
assert.equal(model.doGenerateCalls.length, calls);
assert.equal((await agent.run('Four', { threadId, ...a })).output, 'Table/How many guests?');
assert.equal((await agent.run('Four', { threadId: other.threadId, ...b })).output, 'Birthday/How many guests?');

const seeded = await agent.run('Table', { ...a, prior: [['Earlier', 'Private']] });
assert.equal(seeded.output, 'Earlier/Private');
assert.equal((await agent.run('Four', { threadId: seeded.threadId, ...a })).output, 'Table/Earlier/Private');
const saved = await agent.restore(seeded.threadId, a);
assert.deepEqual(
  saved.history.map(message => message.content),
  ['Table', 'Earlier/Private', 'Four', saved.output],
);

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
  const result = await limited.run(question, { threadId: id, ...a });
  assert.equal(result.status, 'completed');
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
await assert.rejects(agent.run('hello', { threadId: crypto.randomUUID(), ...corrupt }), Error);
assert.equal(model.doGenerateCalls.length, previous);
