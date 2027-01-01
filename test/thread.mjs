import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import bounds from './approval-bounds.json' with { type: 'json' };
import sample from './read-history.json' with { type: 'json' };
import { createAgent, durableStorage, memoryStorage, tool, webStorage } from '@agent-inside/core';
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
assert.deepEqual(written.compression, notes);
// An unexpected client response is a storage failure, not a version conflict.
await assert.rejects(redisStorage({ eval: async () => null }).save('one', snapshot('second', 1), []), TypeError);

const a = { storage: memoryStorage() };
const b = { storage: memoryStorage() };
assert.deepEqual(await agent.run('Private question'), {
  status: 'completed',
  output: 'How many guests?',
  usage: { requests: 1, inputTokens: 1, outputTokens: 1, totalTokens: 2 },
});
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
  usage: { requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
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
const generations = [];
function beforeGenerate({ question, step }) {
  generations.push([question, step]);
}
const longChat = createAgent({
  plugins: [{ id: 'inspect', hooks: { beforeGenerate } }],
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
const compressedReply = longChat.stream(topic(42), options);
for await (const event of compressedReply.stream) {
  if (event.type === 'progress') stages.push(event.stage);
}
assert.equal((await compressedReply.result).usage.requests, 2);
assert.deepEqual(stages, ['compress', 'generate']);
// No plugin callback for restore or compression. Each new turn starts at zero.
assert.equal(generations.length, 43);
assert.deepEqual(generations.at(-1), [topic(42), 0]);
assert.ok(generations.every(([question, step]) => step === 0 && !question.includes('private screen')));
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
assert.ok(!('compressionJson' in compressed));
// A malformed summary must not block recovery or reach generation.
const invalid = structuredClone(compressed);
invalid.compression.goals[0].constraints = 'invalid';
await longChat.run('Check', {
  tokenBudget: 100,
  threadId: options.threadId,
  storage: { load: async () => invalid, save: async () => true },
});
assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
for (const [version, included] of [
  [undefined, true],
  [1, true],
  [2, false],
  [0, false],
  [null, false],
]) {
  const row = structuredClone(compressed);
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
  if (included) assert.equal(writes.at(-1).compression.messageId, compressed.compression.messageId);
  else assert.equal(writes.at(-1).compression, undefined);
}
for (const extension of [{ huge: 9007199254740992 }, { fraction: 0.1 }, { kept: true }]) {
  const row = structuredClone(compressed);
  row.compression = { ...row.compression, ...extension };
  const writes = [];
  const storage = {
    load: async () => row,
    async save(id, thread) {
      writes.push(thread);
      return true;
    },
  };
  assert.equal((await longChat.run('Check', { ...options, storage })).output, 'OK');
  assert.equal(writes.at(-1).compression, undefined);
  assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
}
// A store cannot supply an internal wire field or turn serialized text into trusted notes.
for (const compression of [undefined, JSON.stringify(compressed.compression)]) {
  const row = { ...compressed, compression, compressionJson: JSON.stringify(compressed.compression) };
  const storage = { load: async () => row, save: async () => true };
  assert.equal((await longChat.run('Check', { ...options, storage })).output, 'OK');
  assert.ok(!JSON.stringify(lastPrompt).includes('terrace'));
}
// Malformed optional metadata must not block recovery of the retained originals.
const deep = { nested: [] };
for (let i = 0, node = deep.nested; i < 130; i++) {
  node.push([]);
  node = node[0];
}
const cycle = {};
cycle.self = cycle;
const hiddenCycle = { kept: true };
hiddenCycle.self = hiddenCycle;
hiddenCycle.toJSON = () => ({ kept: true });
for (const extra of [1n, '\ud800', deep, NaN, Infinity, cycle, hiddenCycle]) {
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
  const eventStart = compressionEvents.length;
  await longChat.run('next', thread);
  assert.equal(compressions.length, before);
  assert.deepEqual(
    compressionEvents
      .slice(eventStart)
      .filter(event => event.event === 'compression')
      .map(event => event.compressionOutcome),
    extra ? ['skipped_oversized_pair'] : [],
  );
  assert.equal(saved.history.length, extra ? 2 : 4);
  if (!extra) assert.equal(Buffer.byteLength(JSON.stringify(saved.history)), 16 * 1024);
}

// Screen state narrows what a request can carry. It never blocks a saved conversation.
{
  let sent;
  let answer = 'a'.repeat(900);
  const summary = { summary: 'Earlier topics', goals: [] };
  const screenChat = createAgent({
    model: {
      async doGenerate({ prompt }) {
        const compressing = prompt[0].content.startsWith('Summarize prior');
        if (!compressing) sent = prompt;
        return {
          content: [{ type: 'text', text: compressing ? JSON.stringify(summary) : answer }],
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      },
    },
  });
  const storage = memoryStorage();
  const threadId = crypto.randomUUID();
  const ephemeral = { rows: 'r'.repeat(4000) };
  const asked = () => sent.filter(m => m.role === 'user').map(m => m.content[0].text);
  const saved = async () => (await screenChat.restore(threadId, { storage })).history.map(m => m.content);
  let omitted = false;
  await screenChat.run('topic 1', { storage, newThreadId: threadId, ephemeral });
  for (let i = 2; i <= 40; i++) {
    const [oldest] = await saved();
    await screenChat.run(`topic ${i}`, { storage, threadId, ephemeral });
    // Omission applies to one request. The saved thread keeps the exchange.
    omitted ||= !asked().includes(oldest) && (await saved()).includes(oldest);
    assert.equal(asked().at(-2), `topic ${i - 1}`);
    assert.match(asked().at(-1), new RegExp(`topic ${i}$`));
    const dialogue = sent.slice(1, -1).map(m => ({ [m.role]: m.content[0].text }));
    assert.ok(Buffer.byteLength(JSON.stringify(dialogue)) + 4000 <= 16 * 1024);
  }
  assert.ok(JSON.stringify(sent).includes('Earlier topics'));
  assert.ok(omitted);
  await screenChat.run('topic 41', { storage, threadId, tokenBudget: 100, ephemeral });
  const withScreen = asked().length;
  await screenChat.run('topic 42', { storage, threadId, tokenBudget: 100 });
  assert.ok(asked().length > withScreen);
  await assert.rejects(
    screenChat.run('topic 43', { storage, threadId, ephemeral: { rows: 'r'.repeat(16 * 1024) } }),
    error => error.reason === 'limit',
  );
  // One saved answer can leave no room beside even a clock.
  answer = 'b'.repeat(16300);
  const long = { storage, threadId: crypto.randomUUID() };
  await screenChat.run('long', { storage, newThreadId: long.threadId });
  answer = 'OK';
  for (const options of [{ timeZone: 'Asia/Tokyo' }, { ephemeral }]) {
    const row = await storage.load(long.threadId);
    const thread = { threadId: long.threadId, storage: { load: async () => row, save: async () => true } };
    assert.equal((await screenChat.run('follow up', { ...thread, ...options })).output, 'OK');
    assert.equal(asked().length, 1);
    assert.doesNotMatch(sent[0].content, /dialogue|Earlier notes/);
  }
}

// Compression cannot consume a spent budget or replace a successful answer.
for (const failure of [
  'budget',
  'size',
  'provider',
  'invalid',
  'truncated',
  'shape',
  'unicode',
  'extraCall',
  'missingCall',
]) {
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
        const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
        if (compressing) {
          attempts++;
          if (failure === 'extraCall')
            return {
              content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'write', input: '{}' }],
              finishReason: { unified: 'stop' },
              usage,
            };
          if (failure === 'missingCall')
            return {
              content: [{ type: 'text', text: JSON.stringify(memory) }],
              finishReason: { unified: 'tool-calls' },
              usage,
            };
          if (failure === 'unicode') return { content: [{ type: 'text', text: '\ud800' }] };
          if (failure === 'truncated') return { content: [], finishReason: { unified: 'length' } };
          if (failure === 'shape')
            return { content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'write', input: '{}' }] };
          if (failure === 'provider') throw new Error('Unavailable');
        }
        return {
          content: [{ type: 'text', text: compressing ? '{"summary":"bad","goals":[],"approve":true}' : 'OK' }],
          usage,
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
  if (failure === 'size') {
    const row = await store.load(first.threadId);
    const state = JSON.parse(row.state);
    const messages = [...row.messages];
    for (let id = 5; id <= 20; id += 2) {
      messages.push(
        { messageId: id, role: 'user', content: 'c'.repeat(9000) },
        { messageId: id + 1, role: 'assistant', content: 'OK' },
      );
    }
    state.last = 20;
    state.pairs = 10;
    assert.equal(await store.save(first.threadId, { ...row, state: JSON.stringify(state), messages }, []), true);
  }
  const result = await fallback.run('next', {
    storage,
    threadId: first.threadId,
    tokenBudget: failure === 'budget' ? 2 : undefined,
  });
  assert.equal(result.output, 'OK');
  assert.equal(attempts, ['budget', 'size'].includes(failure) ? 0 : 1);
  assert.equal(saves, 3);
  if (failure === 'extraCall' || failure === 'missingCall') {
    assert.deepEqual(result.usage, { requests: 2, inputTokens: 2, outputTokens: 2, totalTokens: 4 });
  }
  assert.equal((await fallback.restore(first.threadId, { storage })).history.length, 4);
  assert.equal((await storage.load(first.threadId)).compression, undefined);
  const outcome = {
    budget: 'skipped_budget',
    size: 'skipped_request_size',
    provider: 'unavailable',
    invalid: 'invalid',
    truncated: 'invalid',
    shape: 'invalid',
    extraCall: 'invalid',
    missingCall: 'invalid',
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

async function checkReadHistory() {
  const storage = memoryStorage();
  const save = storage.save.bind(storage);
  storage.save = (id, row, added) => {
    assert(added.every(m => !('tools' in m)));
    return save(id, row, added);
  };
  let lookups = 0;
  const lookup = tool({
    description: 'Find a reservation',
    inputSchema: z.object({ venue: z.string().default('West') }),
    outputSchema: z.object({ booking: z.string() }),
    execute() {
      lookups++;
      return { ...sample.tools[0].output, secret: 'hidden' };
    },
  });
  let args = sample.tools[0].input;
  let first = true;
  const requests = [];
  const model = {
    async doGenerate({ prompt }) {
      const read = first;
      requests.push(prompt);
      first = false;
      return {
        content: [
          read
            ? {
                type: 'tool-call',
                toolName: 'find_booking',
                toolCallId: 'one',
                input: JSON.stringify(args),
              }
            : { type: 'text', text: sample.answer },
        ],
        finishReason: { unified: read ? 'tool-calls' : 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  };
  const agent = createAgent({ model, tools: { find_booking: lookup } });
  const { threadId } = await agent.run(sample.question, { storage });
  assert.deepEqual((await storage.load(threadId)).messages[1].tools, sample.tools);
  assert(!JSON.stringify((await agent.restore(threadId, { storage })).history).includes('B42'));
  args = {};
  first = true;
  await agent.run(sample.question, { storage, threadId });
  const defaulted = await storage.load(threadId);
  assert.equal(requests.at(-1).filter(m => m.role === 'tool').length, 2);
  assert.deepEqual(defaulted.messages[1].tools, sample.tools);
  assert(!('tools' in defaulted.messages.at(-1)));
  args = sample.tools[0].input;
  first = true;
  const before = lookups;
  await agent.run(sample.question, { storage, threadId });
  assert.equal(lookups, before + 1);
  assert.equal(requests.at(-2).filter(m => m.role === 'tool').length, 1);
  assert.equal(requests.at(-1).filter(m => m.role === 'tool').length, 1);
  assert.equal(requests.at(-1).at(-1).role, 'tool');
  const repeated = await storage.load(threadId);
  assert.deepEqual(
    repeated.messages.flatMap(m => m.tools ?? []),
    sample.tools,
  );
  assert.deepEqual(repeated.messages.at(-1).tools, sample.tools);
  const systems = new Set();
  for (let i = 1; i <= 5; i++) {
    await agent.run(sample.followup, { storage, threadId });
    const prompt = requests.at(-1);
    systems.add(prompt[0].content);
    const results = prompt.filter(m => m.role === 'tool');
    assert.equal(results.length, i <= 4 ? 1 : 0);
    if (i <= 4) {
      assert.deepEqual(prompt.find(m => m.content[0].type === 'tool-call').content[0].input, sample.tools[0].input);
      assert.deepEqual(results[0].content[0].output.value, sample.tools[0].output);
    }
  }
  assert.equal(systems.size, 1, 'Dropping lookup context must restore the original prompt size');
  assert(!JSON.stringify(await storage.load(threadId)).includes('B42'));
  const redacted = {
    toJSON(key) {
      assert.equal(key, 'ephemeral');
      return null;
    },
  };
  for (const ephemeral of [{ screen: 'private' }, redacted]) {
    first = true;
    const privateTurn = await agent.run(sample.question, { storage, ephemeral });
    assert(!JSON.stringify(await storage.load(privateTurn.threadId)).includes('B42'));
  }
  first = true;
  const changed = await agent.run(sample.question, { storage });
  const previous = await storage.load(changed.threadId);
  previous.messages[1].tools[0].output.booking = 'B41';
  assert(await storage.save(changed.threadId, previous, []));
  first = true;
  await agent.run(sample.question, { storage, threadId: changed.threadId });
  assert.deepEqual(
    requests
      .at(-1)
      .filter(m => m.role === 'tool')
      .map(m => m.content[0].output.value.booking),
    ['B41', sample.tools[0].output.booking],
  );
  // An empty group stops selection before older results.
  const empty = await storage.load(changed.threadId);
  empty.messages.at(-1).tools = [];
  assert(await storage.save(changed.threadId, empty, []));
  await agent.run(sample.followup, { storage, threadId: changed.threadId });
  assert(!requests.at(-1).some(m => m.role === 'tool'));
  assert(!(await storage.load(changed.threadId)).messages.some(m => 'tools' in m));
  first = true;
  const prior = await agent.run(sample.question, { storage });
  // A file added while revalidating a saved lookup belongs to the next question.
  const files = [];
  const withFile = tool({
    description: lookup.description,
    inputSchema: lookup.inputSchema,
    outputSchema: lookup.outputSchema.refine(() => {
      if (!files.length) files.push({ mediaType: 'image/png', data: Uint8Array.of(1) });
      return true;
    }),
    execute: () => sample.tools[0].output,
  });
  const attached = createAgent({ model, tools: { find_booking: withFile } });
  await attached.restore(prior.threadId, { storage });
  assert.equal(files.length, 0, 'Restoring dialogue must skip lookup validation');
  await attached.run(sample.followup, { storage, threadId: prior.threadId, files });
  assert.equal(files.length, 1);
  const followup = requests.at(-1);
  assert.ok(!followup.at(-1).content.some(part => part.type === 'file'));
  assert.ok(followup.some(m => m.role === 'tool'));
  first = true;
  const pending = attached.stream(sample.question, { storage, threadId: prior.threadId, files });
  files[0].data[0] = 2;
  files[0].mediaType = 'image/jpeg';
  files.length = 0;
  await pending.result;
  const prompt = requests.at(-2);
  const file = prompt.at(-1).content.find(part => part.type === 'file');
  assert.equal(file.mediaType, 'image/png');
  assert.deepEqual(file.data.data, Uint8Array.of(1));
  assert.ok(!prompt.some(m => m.role === 'tool'));
  assert.equal(requests.at(-1).filter(m => m.role === 'tool').length, 1);
  assert.ok((await storage.load(prior.threadId)).messages.every(m => !m.tools));
  // A stored string must never bypass schema validation as a pre-encoded read.
  const invalid = { ...sample.tools[0], output: { booking: 42 } };
  for (const tools of [[invalid], [JSON.stringify(invalid)], JSON.stringify([invalid])]) {
    first = true;
    const stale = await agent.run(sample.question, { storage });
    const row = await storage.load(stale.threadId);
    row.messages[1].tools = tools;
    assert(await storage.save(stale.threadId, row, []));
    await agent.run(sample.followup, { storage, threadId: stale.threadId });
    assert(!requests.at(-1).some(m => m.role === 'tool'));
    assert(!('tools' in (await storage.load(stale.threadId)).messages[1]));
  }
}
await checkReadHistory();

async function checkReadBounds() {
  const { recheck, depths } = sample;
  const storage = memoryStorage();
  const prompts = [];
  const calls = [];
  const steps = [];
  let nested;
  const check = tool({
    description: 'Return the requested data.',
    inputSchema: z.object({ key: z.string() }),
    outputSchema: z.unknown(),
    execute({ key }) {
      calls.push(key);
      return key === 'deep' ? nested : { key, data: 'x'.repeat(recheck.sizes[key]) };
    },
  });
  const model = {
    async doGenerate({ prompt }) {
      prompts.push(prompt.filter(m => m.role === 'tool').map(m => m.content[0].output.value));
      const key = steps.shift();
      return {
        content: [
          key ? { type: 'tool-call', toolName: 'check', input: JSON.stringify({ key }) } : { type: 'text', text: 'ok' },
        ],
      };
    },
  };
  const agent = createAgent({ model, tools: { check } });
  steps.push('old');
  const { threadId } = await agent.run('a'.repeat(recheck.questionBytes), { storage });
  steps.push('repeat', 'id');
  await agent.run('important', { storage, threadId });
  steps.push('repeat');
  await agent.run('latest', { storage, threadId, instructions: 't'.repeat(recheck.instructionBytes) });
  assert.deepEqual(calls, recheck.calls);
  // Removing an exact repeat must not add older reads or evict the recent ID.
  assert.deepEqual(
    prompts.at(-2).map(value => value.key),
    recheck.before,
  );
  assert.deepEqual(
    prompts.at(-1).map(value => value.key),
    recheck.after,
  );
  for (const depth of depths) {
    nested = 'B42';
    for (let i = 0; i < depth; i++) nested = [nested];
    steps.push('deep');
    const turn = await agent.run(sample.question, { storage });
    assert.deepEqual(prompts.at(-1), [nested]);
    assert.deepEqual((await storage.load(turn.threadId)).messages[1].tools[0].output, nested);
    await agent.run(sample.followup, { storage, threadId: turn.threadId, instructions: 'abc' });
    assert.deepEqual(prompts.at(-1), [nested]);
  }
}
await checkReadBounds();

// The booking selected at submission stays fixed while the app can still revoke access.
async function checkSelection(method, mode) {
  const ephemeral = { selected: { booking: 'B42' } };
  const context = { allowed: true };
  function switchBooking() {
    ephemeral.selected.booking = 'B43';
    context.allowed = mode !== 'revoked';
  }
  const seen = [];
  const writes = [];
  const change = tool({
    id: 'booking.update',
    description: 'Move the booking to 19:00',
    enabled: context => context.allowed,
    inputSchema: z.object({ booking: z.string() }),
    outputSchema: z.string(),
    preview: changes => ({ revision: '1', summary: 'Move to 19:00?', changes }),
    execute({ booking }) {
      writes.push(booking);
      return 'Saved';
    },
  });
  const model = {
    async doGenerate({ prompt, tools }) {
      const bookings = prompt.at(-1).content[0].text.match(/B4[23]/g);
      seen.push(...bookings);
      if (!tools.length) return { content: [{ type: 'text', text: 'Unavailable' }] };
      const input = JSON.stringify({ booking: bookings[0] });
      return { content: [{ type: 'tool-call', toolName: 'change', input }] };
    },
  };
  const agent = createAgent({ model, tools: { change }, version: '1' });
  const question = 'Move this booking to 19:00';
  const storage = memoryStorage();
  const options = { storage, ephemeral, context, preview: mode === 'preview' };
  let result;
  if (method === 'run') {
    const load = storage.load;
    storage.load = id => {
      switchBooking();
      return load(id);
    };
    result = await agent.run(question, options);
  } else if (method === 'stream') {
    const pending = agent.stream(question, options);
    switchBooking();
    result = await pending.result;
  } else {
    const request = new Request('https://booking.example/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    const response = agent.handle(request, options);
    switchBooking();
    result = await (await response).json();
  }
  assert.deepEqual(seen, ['B42']);
  assert.deepEqual(writes, mode === 'execute' ? ['B42'] : []);
  assert.equal(result.status, { preview: 'pending', execute: 'executed', revoked: 'completed' }[mode]);
  if (mode === 'preview') assert.deepEqual(result.changes, { booking: 'B42' });
}
for (const method of ['run', 'stream', 'handle'])
  for (const mode of ['preview', 'execute', 'revoked']) await checkSelection(method, mode);

// Access checks can cancel the request synchronously after the claim is saved.
for (const stage of ['save', 'enabled', 'commit']) {
  const rows = memoryStorage();
  const controller = new AbortController();
  let claimed = false;
  let checks = 0;
  const storage = {
    load: rows.load,
    async save(id, thread, added) {
      const saved = await rows.save(id, thread, added);
      claimed = JSON.parse(thread.state).action.state === 'claimed';
      if (claimed && stage === 'save') controller.abort();
      return saved;
    },
  };
  const change = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    enabled() {
      if (claimed && stage === 'save') assert.fail('Cancelled request has no active scope');
      if (claimed && ++checks === (stage === 'commit' ? 2 : 1)) controller.abort();
      return true;
    },
    inputSchema: z.object({}),
    outputSchema: z.string(),
    preview: () => ({ revision: '1', summary: 'Reserve?', changes: { seats: 2 } }),
    execute: () => assert.fail('Cancelled write'),
  });
  const { threadId, actionId } = await change({}, { storage });
  const decision = { actionId, action: 'approve', storage };
  const stopped = await change({ ...decision, signal: controller.signal });
  assert.equal(stopped.status, 'not_executed');
  assert.deepEqual(await change.restore(threadId, { storage }), stopped);
  assert.deepEqual(await change(decision), stopped);
}

async function checkApprovalBounds() {
  const storage = memoryStorage();
  const writes = [];
  function nested(depth) {
    return Array.from({ length: depth }).reduce(value => [value], 1);
  }
  const seats = nested(bounds.inputDepth);
  let receipt = '席'.repeat(Math.floor(bounds.receiptBytes / 3)) + '!';
  let changes = { seats: 1 };
  const change = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    inputSchema: z.object({ seats: z.any() }),
    outputSchema: z.object({ status: z.literal('completed'), text: z.string(), extra: z.unknown() }),
    preview: () => ({ revision: '1', summary: 'Seats?', changes }),
    execute(input) {
      writes.push(input.seats);
      return { status: 'completed', text: receipt, extra: nested(bounds.resultDepth) };
    },
  });
  const model = {
    async doGenerate({ prompt }) {
      const text = prompt.at(-1).content[0].text;
      return {
        content: [
          text.startsWith('Reserve')
            ? { type: 'tool-call', toolName: 'change', input: JSON.stringify({ seats }) }
            : { type: 'text', text: 'Hi' },
        ],
      };
    },
  };
  const chat = createAgent({ model, tools: { change }, version: '1' });
  const { threadId } = await chat.run('Hello'.padEnd(bounds.questionBytes), { storage });
  const question = 'Reserve seats'.padEnd(bounds.questionBytes);
  const first = await chat.run(question, { threadId, storage });
  const saved = await chat.restore(threadId, { storage });
  assert.equal(saved.actionId, first.actionId);
  assert.deepEqual(saved.history, [{ role: 'user', content: question }]);
  changes = { seats: nested(bounds.termsDepth) };
  const revised = await chat.run({ actionId: first.actionId, action: 'approve', storage });
  assert.equal(revised.status, 'pending');
  assert.notEqual(revised.actionId, first.actionId);
  assert.deepEqual((await chat.restore(threadId, { storage })).changes, changes);
  assert.deepEqual(writes, []);
  async function checkReceipt({ actionId, threadId }, expected) {
    const decision = { actionId, action: 'approve', storage };
    const result = await chat.run(decision);
    assert.equal(result.status, 'executed');
    assert.equal(result.output, expected);
    assert.equal((await storage.load(threadId)).messages.at(-1).content, expected);
    assert.equal((await chat.restore(threadId, { storage })).output, expected);
    assert.deepEqual(await chat.run(decision), result);
  }
  await checkReceipt(revised, receipt);
  assert.deepEqual(writes, [seats]);
  receipt += '!';
  await checkReceipt(await chat.run('Reserve seats', { storage }), 'Action completed.');
  assert.deepEqual(writes, [seats, seats]);

  // A completed answer survives even when its whole pair falls outside the history window.
  const large = await chat.stream('Hello'.padEnd(bounds.oversizedHistoryQuestionBytes), { storage }).result;
  const reopened = await chat.restore(large.threadId, { storage });
  assert.equal(reopened.status, 'completed');
  assert.equal(reopened.output, large.output);
  assert.deepEqual(reopened.history, []);
  assert.equal(reopened.usage.requests, 0);
  assert.equal((await storage.load(large.threadId)).version, 1);

  // The question fits on input but exceeds the history budget by one byte.
  const long = 'Reserve'.padEnd(bounds.oversizedHistoryQuestionBytes);
  const expiring = await chat.run(long, { storage });
  const now = Date.now;
  try {
    Date.now = () => expiring.expiresAt;
    const expired = await chat.restore(expiring.threadId, { storage });
    assert.equal(expired.status, null);
    assert.deepEqual(expired.history, []);
    assert.equal((await storage.load(expiring.threadId)).messages[0].content, long);
    assert.equal((await chat.run('Hi', { threadId: expiring.threadId, instructions: 'brief', storage })).output, 'Hi');
  } finally {
    Date.now = now;
  }

  const direct = await change({ seats: nested(bounds.termsDepth) }, { storage });
  assert.deepEqual(await change.restore(direct.threadId, { storage }), direct);
  assert.equal((await change({ actionId: direct.actionId, action: 'reject', storage })).status, 'rejected');
  assert.deepEqual(writes, [seats, seats]);

  // A truncated display string must not lose a completed write.
  const complete = 'Reserved 🎉';
  for (const [text, expected] of [
    [complete, complete],
    [complete.slice(0, -1), 'Action completed.'],
  ]) {
    receipt = text;
    const offer = await change({ seats: 2 }, { storage });
    const approve = { actionId: offer.actionId, action: 'approve', storage };
    const saved = await change(approve);
    assert.equal(saved.status, 'executed');
    assert.equal(saved.output, expected);
    assert.equal((await change.restore(offer.threadId, { storage })).output, saved.output);
    assert.deepEqual(await change(approve), saved);
  }
  assert.deepEqual(writes, [seats, seats, 2, 2]);
}
await checkApprovalBounds();
