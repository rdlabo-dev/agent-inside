import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent, durableStorage, memoryStorage, webStorage } from '@agent-inside/core';
import { redisStorage } from '@agent-inside/core/redis';

assert.throws(() => webStorage(), /IndexedDB/);
const model = new MockLanguageModelV4({
  modelId: 'offline',
  async doGenerate({ prompt }) {
    const history = prompt.slice(1, -1).map(m => m.content[0].text);
    const text = history.length ? history.join('/') : 'How many guests?';
    return {
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      warnings: [],
    };
  },
});
const agent = createAgent({ model });
// A storage adapter must reject both duplicate creates and stale updates.
function snapshot(state, version) {
  return { state, version, messages: [] };
}
const rows = new Map();
const store = {
  get: async key => rows.get(key),
  put: async (key, row) => rows.set(key, row),
  transaction: work => work(store),
};
for (const prefix of [null, false, {}]) {
  assert.throws(() => durableStorage(store, { prefix }), TypeError);
  assert.throws(() => redisStorage({}, { prefix }), TypeError);
  assert.throws(() => webStorage({ prefix }), TypeError);
}
assert.ok(await durableStorage(store, { prefix: '' }).save('raw', snapshot('first', 0), []));
assert.equal(rows.get('raw').state, 'first');
rows.set('guest:partial', { state: 'existing' });
assert.equal(await durableStorage(store, { prefix: 'guest' }).save('partial', snapshot('replacement', 0), []), false);
assert.equal(rows.get('guest:partial').state, 'existing');
for (const storage of [memoryStorage(), durableStorage(store, { prefix: 'guest' })]) {
  assert.equal(await storage.save('one', snapshot('first', 0), []), true);
  assert.equal(await storage.save('one', snapshot('duplicate', 0), []), false);
  assert.equal(await storage.save('one', snapshot('second', 1), []), true);
  assert.equal(await storage.save('one', snapshot('stale', 1), []), false);
  assert.deepEqual(await storage.load('one'), snapshot('second', 2));
}
assert.equal(await durableStorage(store, { prefix: 'other' }).load('one'), undefined);
const redis = redisStorage(
  {
    async eval(script, { keys, arguments: args }) {
      assert.ok(script);
      assert.deepEqual(keys, ['guest:one']);
      if (!args.length) return [JSON.stringify(snapshot('first', 1)), '1'];
      assert.equal(args[0], '1');
      assert.deepEqual(JSON.parse(args[1]), snapshot('second', 2));
      return 0;
    },
  },
  { prefix: 'guest' },
);
assert.deepEqual(await redis.load('one'), snapshot('first', 1));
assert.equal(await redis.save('one', snapshot('second', 1), []), false);
const notes = { messageId: 2, version: 2, format: 'future' };
let written;
const writer = redisStorage({
  async eval(script, { arguments: args }) {
    written = JSON.parse(args[1]);
    return 1;
  },
});
assert.equal(await writer.save('one', { ...snapshot('second', 1), compression: notes }, []), true);
assert.equal(written.compression, JSON.stringify(notes));
const portable = { messageId: 2, version: 1, summary: 'Earlier', goals: [], safe: Number.MAX_SAFE_INTEGER };
assert.equal(await writer.save('one', { ...snapshot('second', 1), compression: portable }, []), true);
assert.deepEqual(written.compression, portable);
for (const extension of [{ huge: 9007199254740992 }, { fraction: 0.1 }]) {
  const nonportable = { ...portable, ...extension };
  assert.equal(await writer.save('one', { ...snapshot('second', 1), compression: nonportable }, []), true);
  assert.equal(written.compression, JSON.stringify(nonportable));
}
// An unexpected client response is a storage failure, not a version conflict.
await assert.rejects(redisStorage({ eval: async () => null }).save('one', snapshot('second', 1), []), TypeError);

const a = { storage: memoryStorage() };
const b = { storage: memoryStorage() };
assert.deepEqual(await agent.run('Private question'), { status: 'completed', output: 'How many guests?' });
const [first, other] = await Promise.all([agent.run('Table', a), agent.run('Birthday', b)]);
const { threadId } = first;
const initial = await a.storage.load(threadId);
assert.deepEqual(initial.messages, [
  { messageId: 1, role: 'user', content: 'Table' },
  { messageId: 2, role: 'assistant', content: 'How many guests?' },
]);
assert.ok(!initial.state.includes('How many guests?'));
assert.equal((await a.storage.load(threadId)).version, 1);
// Missing or reordered originals must not silently change the model context.
for (const messages of [
  initial.messages.slice(1),
  [...initial.messages].reverse(),
  [{ ...initial.messages[0], role: 'assistant' }, initial.messages[1]],
]) {
  const storage = { load: async () => ({ ...initial, messages }), save: () => assert.fail('Invalid thread saved') };
  await assert.rejects(agent.run('Next', { threadId, storage }), { reason: 'thread_conflict' });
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

// Only the thread ID and scoped storage carry the conversation across calls.
{
  const messages = [
    'Table for four?',
    '19:00 or 20:00',
    'What about six?',
    '20:00',
    'How many did I ask for first?',
    'Four',
  ];
  let next = 0;
  const chat = createAgent({
    model: {
      async doGenerate({ prompt }) {
        assert.deepEqual(
          prompt.slice(1).map(m => m.content[0].text),
          messages.slice(0, next + 1),
        );
        next += 2;
        return { content: [{ type: 'text', text: messages[next - 1] }] };
      },
    },
  });
  const first = await chat.run(messages[0], a);
  const followUp = { threadId: first.threadId, ...a };
  await chat.run(messages[2], followUp);
  await chat.run(messages[4], followUp);
  const saved = await chat.restore(first.threadId, a);
  assert.deepEqual(
    saved.history.map(message => message.content),
    messages,
  );
}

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
    load: () => ({ state: JSON.stringify({ history: [['question', '\ud800']] }), version: 1 }),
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
const compressionEvents = [];
let lastPrompt;
const longChat = createAgent({
  logger: {
    debug: entry => compressionEvents.push(entry),
    info() {},
    warn() {},
    error() {},
  },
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
assert.equal(compressions.length, 0);
const reopened = await longChat.restore(options.threadId, { storage: options.storage });
assert.equal(reopened.history.length, 80);
assert.ok(Buffer.byteLength(JSON.stringify(reopened.history)) <= 16 * 1024);
assert.equal(reopened.history[0].content, topic(2));
assert.ok(!JSON.stringify(reopened).includes('terrace'));
const stages = [];
await longChat.run(topic(42), { ...options, onProgress: stage => stages.push(stage) });
assert.deepEqual(stages, ['compress', 'generate']);
assert.equal(compressions[0].data.dialogue[0][0], 'Dinner for four, lunch for two');
const compressed = await options.storage.load(options.threadId);
assert.deepEqual(compressed.compression, {
  messageId: compressions[0].data.dialogue.length * 2,
  version: 1,
  ...memory,
});
assert.deepEqual(
  compressionEvents.filter(event => event.event === 'compression').map(event => event.compressionOutcome),
  ['accepted'],
);
assert.equal(compressionEvents.find(event => event.purpose === 'compress')?.event, 'generate');
assert.equal(compressed.messages[0].messageId, compressed.compression.messageId + 1);
assert.equal(compressed.messages.at(-1).messageId, 86);
assert.equal(
  (await longChat.restore(options.threadId, { storage: options.storage })).history[0].content,
  compressed.messages[0].content,
);
assert.equal(compressed.version, 43);
assert.ok(!compressed.state.includes('terrace'));
// A malformed summary must not block recovery or reach generation.
const invalid = structuredClone(compressed);
invalid.compression.goals[0].constraints = 'invalid';
await longChat.run('Check', {
  tokenBudget: 100,
  threadId: options.threadId,
  storage: { load: async () => invalid, save: async () => true },
});
assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
for (const [version, included, preserved] of [
  [undefined, true, true],
  [1, true, true],
  [2, false, true],
  [0, false, false],
  [null, false, false],
]) {
  const row = structuredClone(compressed);
  row.compression.future = { kept: true };
  if (version === undefined) delete row.compression.version;
  else row.compression.version = version;
  const writes = [];
  const storage = {
    load: async () => row,
    async save(id, thread) {
      writes.push(thread);
      return true;
    },
  };
  const restored = await longChat.restore(options.threadId, { storage });
  assert.deepEqual(restored.history, (await longChat.restore(options.threadId, { storage: options.storage })).history);
  assert.equal((await longChat.run('Check', { ...options, storage })).output, 'OK');
  assert.equal(JSON.stringify(lastPrompt).includes('terrace'), included);
  if (preserved) {
    const written = writes.at(-1).compression;
    assert.deepEqual((typeof written === 'string' ? JSON.parse(written) : written).future, { kept: true });
  } else assert.equal(writes.at(-1).compression, undefined);
}
for (const compression of [
  {
    messageId: compressed.compression.messageId,
    version: 2,
    format: 'future',
  },
  { version: 2, message_id: 'opaque', messageId: 'wire' },
  '{"version":2,"message_id":"opaque","messageId":"wire","huge":18446744073709551617}',
  `{"messageId":${compressed.compression.messageId},"version":1,"summary":"The terrace was declined.","goals":[],"huge":9007199254740992}`,
]) {
  const row = structuredClone(compressed);
  row.compression = compression;
  const writes = [];
  const storage = {
    load: async () => row,
    async save(id, thread) {
      writes.push(thread);
      return true;
    },
  };
  assert.equal((await longChat.run('Check', { ...options, storage })).output, 'OK');
  const expected = typeof compression === 'string' ? compression : JSON.stringify(compression);
  assert.equal(writes.at(-1).compression, expected);
  const state = JSON.parse(writes.at(-1).state);
  assert.equal(state.last, null);
  assert.ok(Number.isSafeInteger(state.opaqueLast));
  assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
}
// Malformed optional metadata must not block recovery of the retained originals.
const deep = { nested: [] };
for (let i = 0, node = deep.nested; i < 130; i++) {
  node.push([]);
  node = node[0];
}
const hiddenCycle = { kept: true };
hiddenCycle.self = hiddenCycle;
hiddenCycle.toJSON = () => ({ kept: true });
for (const extra of [1n, '\ud800', deep, NaN, Infinity, hiddenCycle]) {
  const hostile = structuredClone(compressed);
  hostile.compression = { ...hostile.compression, future: extra };
  const hostileStorage = { load: async () => hostile, save: async () => true };
  assert.equal((await longChat.run('Check', { ...options, storage: hostileStorage })).output, 'OK');
  assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
}
for (let i = 43; i <= 63; i++) await longChat.run(topic(i), options);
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
  await longChat.run('next', thread);
  assert.equal(compressions.length - before, extra);
  assert.equal(saved.history.length, extra ? 2 : 4);
  if (!extra) assert.equal(Buffer.byteLength(JSON.stringify(saved.history)), 16 * 1024);
}

// Compression cannot consume a spent budget or replace a successful answer.
for (const failure of ['budget', 'size', 'unsupported', 'provider', 'invalid', 'truncated', 'shape', 'unicode']) {
  let attempts = 0;
  const events = [];
  const fallback = createAgent({
    logger: {
      debug: entry => events.push(entry),
      info() {},
      warn() {},
      error() {},
    },
    model: {
      async doGenerate({ prompt }) {
        const compressing = prompt.at(-1).content[0].text.startsWith('{');
        if (compressing) {
          attempts++;
          if (failure === 'unicode') return { content: [{ type: 'text', text: '\ud800' }] };
          if (failure === 'truncated') return { content: [], finishReason: { unified: 'length' } };
          if (failure === 'shape')
            return { content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'write', input: '{}' }] };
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
    async save(key, data, added) {
      saves++;
      return store.save(key, data, added);
    },
  };
  const first = await fallback.run('a'.repeat(9000), { storage });
  await fallback.run('b'.repeat(9000), { storage, threadId: first.threadId });
  let futureNotes;
  if (failure === 'size' || failure === 'unsupported') {
    const row = await store.load(first.threadId);
    const state = JSON.parse(row.state);
    const messages = [...(failure === 'unsupported' ? row.messages.slice(2) : row.messages)];
    for (let id = 5; id <= 20; id += 2) {
      messages.push(
        { messageId: id, role: 'user', content: 'c'.repeat(9000) },
        { messageId: id + 1, role: 'assistant', content: 'OK' },
      );
    }
    state.last = 20;
    state.pairs = failure === 'unsupported' ? 9 : 10;
    if (failure === 'unsupported') futureNotes = { messageId: 2, version: 2, format: 'future' };
    assert.equal(
      await store.save(
        first.threadId,
        { ...row, state: JSON.stringify(state), messages, ...(futureNotes ? { compression: futureNotes } : {}) },
        [],
      ),
      true,
    );
  }
  const result = await fallback.run('next', {
    storage,
    threadId: first.threadId,
    tokenBudget: failure === 'budget' ? 2 : undefined,
  });
  assert.equal(result.output, 'OK');
  assert.equal(attempts, ['budget', 'size', 'unsupported'].includes(failure) ? 0 : 1);
  assert.equal(saves, 3);
  assert.equal((await fallback.restore(first.threadId, { storage })).history.length, 4);
  assert.equal((await storage.load(first.threadId)).compression, undefined);
  const outcome = {
    budget: 'skipped_budget',
    size: 'skipped_request_size',
    unsupported: 'skipped_unsupported',
    provider: 'unavailable',
    invalid: 'invalid',
    truncated: 'invalid',
    shape: 'invalid',
    unicode: 'invalid',
  }[failure];
  assert.deepEqual(
    events.filter(event => event.event === 'compression').map(event => event.compressionOutcome),
    [outcome],
  );
}

// Cancellation before the next answer preserves the last committed turn.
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
  await chat.run(question, { threadId, storage });
  await assert.rejects(chat.run('next', { threadId, storage, signal: controller.signal }), { name: 'AbortError' });
  const saved = await chat.restore(threadId, { storage });
  assert.equal(saved.output, 'b');
  assert.equal(saved.history[0].content, question);
}

// A concurrent answer wins over the stale turn, including its notes.
{
  const store = memoryStorage();
  const { threadId } = await longChat.run('a'.repeat(9000), { storage: store });
  await longChat.run('b'.repeat(9000), { threadId, storage: store });
  const storage = {
    ...store,
    async save(id, thread, added) {
      assert.deepEqual(
        added.map(m => m.messageId),
        [5, 6],
      );
      assert.equal(thread.compression.messageId, 2);
      await longChat.run('newer', { storage: store, threadId });
      return store.save(id, thread, added);
    },
  };
  await assert.rejects(longChat.run('stale', { threadId, storage }), { reason: 'thread_conflict' });
  assert.equal((await longChat.restore(threadId, { storage })).history.at(-2).content, 'newer');
}
