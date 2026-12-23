import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent, durableStorage, memoryLock, memoryStorage, webStorage } from '@agent-inside/core';
import { redisStorage } from '@agent-inside/core/redis';

assert.throws(() => webStorage(new Map()), /Web Locks/);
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
// The installed Redis entry point includes its script and accepts a caller-owned client.
{
  const calls = [];
  const storage = redisStorage({
    async eval(script, { keys, arguments: [operation, owner, data] }) {
      assert.ok(script.includes('PEXPIRE'));
      calls.push({ keys, operation, owner, data });
      return operation === 'load' ? null : 'OK';
    },
  });
  const result = await agent.run('Table', { storage });
  const key = 'agent-inside:' + result.threadId;
  assert.deepEqual(
    calls.map(call => call.operation),
    ['acquire', 'load', 'save', 'release'],
  );
  for (const call of calls) {
    assert.deepEqual(call.keys, [key, 'lock:' + key]);
    assert.equal(call.owner, calls[0].owner);
  }
  assert.equal(JSON.parse(calls[2].data).id, result.threadId);
}

{
  const store = { async get() {}, async put() {} };
  const order = [];
  const first = durableStorage(store).withLock('one', async () => {
    await Promise.resolve();
    order.push('first');
  });
  const second = durableStorage(store).withLock('one', async () => order.push('second'));
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first', 'second']);
}

for (const prefix of [undefined, '', 'guest']) {
  const rows = new Map();
  const store = {
    async get(key) {
      return rows.get(key);
    },
    async put(key, data) {
      rows.set(key, data);
    },
  };
  const storage = durableStorage(store, { prefix });
  const result = await agent.run('Table', { storage });
  const key = prefix === '' ? result.threadId : (prefix ?? 'agent-inside') + ':' + result.threadId;
  assert.ok(rows.has(key));
  const restored = await agent.restore(result.threadId, { storage: durableStorage(store, { prefix }) });
  assert.equal(restored.history[0].content, 'Table');
}

const a = { storage: memoryStorage() };
const b = { storage: memoryStorage() };

// A failed turn releases its queue, without blocking unrelated threads.
for (const withLock of [a.storage.withLock, memoryLock()]) {
  const order = [];
  const failed = withLock('one', async () => {
    order.push('start');
    await withLock('two', async () => order.push('other'));
    throw new Error('failed');
  });
  const next = withLock('one', async () => order.push('next'));
  await assert.rejects(failed, /failed/);
  await next;
  assert.deepEqual(order, ['start', 'other', 'next']);
}

const independent = memoryLock();
assert.equal(await memoryLock()('one', () => independent('one', async () => 42)), 42);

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
      if (!prompt.at(-1).content[0].text.startsWith('{')) lengths.push(prompt.length);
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

// Keep separate reservations across a long diversion and repeated compression.
const memory = {
  summary: 'The terrace was declined.',
  goals: [
    { goal: 'Dinner', constraints: ['four guests'] },
    { goal: 'Lunch', constraints: ['two guests'] },
  ],
};
const compressions = [];
let lastPrompt;
const longChat = createAgent({
  model: {
    async doGenerate({ prompt, tools, responseFormat }) {
      const question = prompt.at(-1).content[0].text;
      if (question.startsWith('{')) {
        compressions.push({ prompt, tools, responseFormat, data: JSON.parse(question) });
        return { content: [{ type: 'text', text: JSON.stringify(memory) }] };
      }
      lastPrompt = prompt;
      return { content: [{ type: 'text', text: 'OK' }] };
    },
  },
});
const options = { storage: memoryStorage(), ephemeral: { view: 'private screen' } };
options.threadId = (await longChat.run('Dinner for four, lunch for two', options)).threadId;
// Each padded question and reply adds 400 bytes to the restored JSON array.
function topic(i) {
  return ('Topic ' + i).padEnd(335, '.');
}
for (let i = 1; i <= 41; i++) {
  assert.equal(compressions.length, 0);
  assert.equal((await longChat.run(topic(i), options)).output, 'OK');
}
assert.equal(compressions.length, 1);
assert.equal(compressions[0].data.dialogue[0][0], 'Dinner for four, lunch for two');
const reopened = await longChat.restore(options.threadId, { storage: options.storage });
assert.equal(reopened.history.length, 80);
assert.ok(Buffer.byteLength(JSON.stringify(reopened.history)) <= 16 * 1024);
assert.equal(reopened.history[0].content, topic(2));
assert.ok(!JSON.stringify(reopened).includes('terrace'));
for (let i = 42; i <= 62; i++) await longChat.run(topic(i), options);
assert.equal(compressions.length, 2);
assert.deepEqual(compressions[1].data.previous, memory);
for (const { prompt, tools, responseFormat } of compressions) {
  assert.deepEqual(tools, []);
  assert.equal(responseFormat, undefined);
  assert.equal(prompt.length, 2);
  assert.ok(!JSON.stringify(prompt).includes('private screen'));
}
await longChat.run('Make lunch for three', options);
assert.ok(JSON.stringify(lastPrompt).includes('terrace'));
assert.match(lastPrompt.at(-1).content[0].text, /Make lunch for three$/);

// Measure UTF-8 bytes of the restored messages, including JSON escapes.
for (const extra of [0, 1]) {
  const thread = { storage: memoryStorage() };
  const first = await longChat.run('日本語"\n', thread);
  thread.threadId = first.threadId;
  const { history } = await longChat.restore(first.threadId, { storage: thread.storage });
  const template = [...history, { role: 'user', content: '' }, { role: 'assistant', content: 'OK' }];
  const remaining = 16 * 1024 - Buffer.byteLength(JSON.stringify(template));
  const before = compressions.length;
  await longChat.run('x'.repeat(remaining + extra), thread);
  const saved = await longChat.restore(first.threadId, { storage: thread.storage });
  assert.equal(compressions.length - before, extra);
  assert.equal(saved.history.length, extra ? 2 : 4);
  if (!extra) assert.equal(Buffer.byteLength(JSON.stringify(saved.history)), 16 * 1024);
}

// Compression cannot consume a spent budget or replace a successful answer.
for (const failure of ['budget', 'provider', 'invalid', 'unicode']) {
  let attempts = 0;
  const fallback = createAgent({
    model: {
      async doGenerate({ prompt }) {
        const compressing = prompt.at(-1).content[0].text.startsWith('{');
        if (compressing) {
          attempts++;
          if (failure === 'unicode') return { content: [{ type: 'text', text: '\ud800' }] };
          if (failure === 'provider') throw new Error('Unavailable');
        }
        return {
          content: [{ type: 'text', text: compressing ? '{"summary":"bad","goals":[],"approve":true}' : 'OK' }],
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        };
      },
    },
  });
  const store = memoryStorage();
  let saves = 0;
  const storage = {
    ...store,
    async save(key, data) {
      saves++;
      await store.save(key, data);
    },
  };
  const first = await fallback.run('a'.repeat(9000), { storage });
  const result = await fallback.run('b'.repeat(9000), {
    storage,
    threadId: first.threadId,
    tokenBudget: failure === 'budget' ? 2 : undefined,
  });
  assert.equal(result.output, 'OK');
  assert.equal(attempts, failure === 'budget' ? 0 : 1);
  assert.equal(saves, 2);
  assert.equal((await fallback.restore(first.threadId, { storage })).history.length, 2);
  assert.equal(JSON.parse(await storage.load('agent-inside:' + first.threadId)).compression, undefined);
}

// Interrupt compression after the answer has already been generated.
{
  const controller = new AbortController();
  const storage = memoryStorage();
  const chat = createAgent({
    model: {
      async doGenerate({ prompt }) {
        const question = prompt.at(-1).content[0].text;
        if (question.startsWith('{')) controller.abort();
        return { content: [{ type: 'text', text: question[0] }] };
      },
    },
  });
  const { threadId } = await chat.run('a'.repeat(9000), { storage });
  const question = 'b'.repeat(9000);
  await assert.rejects(chat.run(question, { threadId, storage, signal: controller.signal }), { name: 'AbortError' });
  const saved = await chat.restore(threadId, { storage });
  assert.equal(saved.output, 'b');
  assert.equal(saved.history[0].content, question);
}

// A full history with escaping can exceed 8 KiB even for one compression batch.
for (const failAt of [0, 1, 2]) {
  const store = memoryStorage();
  const first = await longChat.run('旅"\\'.repeat(2300), { storage: store });
  const saves = [];
  const storage = {
    ...store,
    async save(key, data) {
      saves.push(JSON.parse(data));
      if (saves.length === failAt) throw new Error('Snapshot failed');
      await store.save(key, data);
    },
  };
  const before = compressions.length;
  const run = longChat.run('次'.repeat(3000), { storage, threadId: first.threadId });
  if (failAt) await assert.rejects(run, /Snapshot failed/);
  else assert.equal((await run).output, 'OK');
  assert.equal(compressions.length - before, failAt === 1 ? 0 : 1);
  assert.equal(saves.length, failAt || 2);
  assert.equal(saves[0].compression, undefined);
  if (failAt !== 1) {
    assert.deepEqual(saves[1].history, saves[0].history);
    assert.deepEqual(saves[1].compression.notes, memory);
  }
  const restored = await longChat.restore(first.threadId, { storage });
  assert.equal(restored.history[0].content[0], failAt === 1 ? '旅' : '次');
}
