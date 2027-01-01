import routing from './routing.json' with { type: 'json' };
import { capture } from './turn.mjs';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

// Fail at construction when a legacy app still expects an independent review.
const unused = { doGenerate: assert.fail };
assert.throws(() => createAgent({ model: unused, reviewer: unused }), /reviewer/);
assert.throws(() => createAgent({ model: unused, async decide() {} }), /reviewer/);
class Config {
  model = unused;
  async reviewer() {}
}
assert.throws(() => createAgent(new Config()), /reviewer/);
assert.throws(() => createAgent({ model: { ...unused, reviewer: unused } }), /reviewer/);
assert.throws(() => createAgent(Object.create({ model: unused, storage: {} })), /storage/);
await assert.rejects(createAgent({ model: unused }).run('Look', Object.create({ images: [] })), /files/);

// The model and repair diagnostics must see the same JSON projection, even
// if a provider edits its copy of the response schema before returning.
{
  const fields = z.strictObject({ guests: z.int() });
  const wire = { type: 'object', properties: { guests: { type: 'integer' } } };
  const projections = [];
  class BookingSchema {
    type = 'object';
    internal = 'privateNote';
    toJSON(key) {
      projections.push(key);
      return wire;
    }
  }
  const output = {
    '~standard': {
      ...fields['~standard'],
      jsonSchema: { input: () => new BookingSchema() },
    },
  };
  const replies = ['{"guests":"4"}', '{"guests":4}'];
  const model = {
    async doGenerate({ prompt, responseFormat }) {
      assert.deepEqual(responseFormat.schema, wire);
      if (replies.length === 1) assert.match(prompt[0].content, /Wrong type: guests \(integer\)/);
      responseFormat.schema.properties.guests.type = 'string';
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  };
  assert.deepEqual((await createAgent({ model }).run('Four guests', { output })).output, { guests: 4 });
  assert.deepEqual(projections, ['schema']);

  const party = tool({
    description: 'Read party size',
    inputSchema: output,
    outputSchema: z.int(),
    execute: assert.fail,
  });
  const steps = [
    { type: 'tool-call', toolName: 'party', input: '{"guests":"4"}' },
    { type: 'text', text: 'Ask' },
  ];
  const reader = {
    async doGenerate({ prompt, tools }) {
      assert.deepEqual(tools[0].inputSchema, wire);
      if (steps.length === 1) assert.match(prompt[0].content, /Wrong type: guests \(integer\)/);
      tools[0].inputSchema.properties.guests.type = 'string';
      return { content: [steps.shift()] };
    },
  };
  const seen = [];
  function beforeGenerate({ tools }) {
    seen.push(tools[0].inputSchema);
  }
  const plugins = [{ id: 'inspect', hooks: { beforeGenerate } }];
  assert.equal((await createAgent({ model: reader, tools: { party }, plugins }).run('Four guests')).output, 'Ask');
  assert.deepEqual(seen, [wire, wire]);
  assert.deepEqual(projections, ['schema', 'inputSchema', 'inputSchema']);
}

// Optional diagnostics must not break a retry at the UTF-8 turn boundary.
for (const [output, invalid, detailed] of [
  [z.object({ qty: z.int() }).refine(v => v.qty > 0, { path: ['\ud800'] }), '{"qty":0}', false],
  [z.object({ qty: z.int() }), '{"qty":"\ud800"}', false],
  [z.object({ qty: z.int() }), '{"qty":"🍷"}', true],
]) {
  const replies = [invalid, '{"qty":1}'];
  const model = {
    async doGenerate({ prompt, tools }) {
      if (replies.length === 1) {
        assert.match(prompt[0].content, /Invalid answer format/);
        assert.equal(prompt[0].content.includes('Wrong type: qty (integer)'), detailed);
        assert.deepEqual(tools, []);
      }
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  };
  assert.deepEqual((await createAgent({ model }).run('One', { output })).output, { qty: 1 });
}

// Reject overflow and ambiguous integer IDs before running validators.
for (const literal of ['1e999', '9007199254740993', '[-9007199254740993]']) {
  const validated = [];
  const amount = tool({
    description: 'Check a value',
    inputSchema: z.object({
      value: z.unknown().transform(value => {
        validated.push(value);
        return value;
      }),
    }),
    outputSchema: z.number(),
    execute: assert.fail,
  });
  const steps = [
    { type: 'tool-call', toolName: 'amount', input: `{"value":${literal}}` },
    { type: 'text', text: 'Try again' },
  ];
  const model = {
    async doGenerate({ tools }) {
      assert.ok(tools);
      return { content: [steps.shift()] };
    },
  };
  const answer = await createAgent({ model, tools: { amount } }).run('Check amount');
  assert.equal(answer.output, 'Try again');
  assert.deepEqual(validated, []);
}

// A loose schema can pass non-finite values. They must never reach the model or storage as null.
for (const [value, output] of [
  [NaN],
  [{ price: Infinity }],
  [[-Infinity]],
  [{ price: Object(Infinity) }],
  [Object.assign(Object(Infinity), { [Symbol.toStringTag]: 'Amount' })],
  [{ amount: 2, [Symbol.toStringTag]: 'Number' }, { amount: 2 }],
  [Object.assign(Object(1), { valueOf: () => 42 }), 42],
  [runInNewContext('Object(NaN)')],
  [runInNewContext('Object(12)'), 12],
  [null, null],
]) {
  const price = tool({
    description: 'Look up the price',
    inputSchema: z.object({ id: z.string(), amount: z.number(), count: z.number() }),
    outputSchema: z.unknown(),
    execute: () => value,
  });
  const args = { id: '9007199254740993', amount: 1.25, count: Number.MAX_SAFE_INTEGER };
  assert.deepEqual(await price(args), value);
  const prompts = [];
  const model = {
    async doGenerate({ prompt }) {
      prompts.push(prompt);
      const part =
        prompts.length === 1
          ? { type: 'tool-call', toolName: 'price', input: JSON.stringify(args) }
          : { type: 'text', text: 'Unknown' };
      return { content: [part] };
    },
  };
  const storage = memoryStorage();
  const newThreadId = crypto.randomUUID();
  const pending = createAgent({ model, tools: { price } }).run('How much?', { storage, newThreadId });
  if (output !== undefined) {
    await pending;
    assert.deepEqual(prompts[1].at(-1).content[0].output.value, output);
    const saved = (await storage.load(newThreadId)).messages.at(-1).tools;
    assert.deepEqual(saved, [{ name: 'price', input: args, output }]);
  } else {
    await assert.rejects(pending, /finite/);
    assert.equal(prompts.length, 1);
    assert.equal(await storage.load(newThreadId), undefined);
  }
}

const files = [
  { mediaType: 'IMAGE/PNG', data: Uint8Array.of(1, 2, 3) },
  new File(['a'], 'first.wav', { type: 'audio/wav' }),
  new Blob(['b'], { type: 'audio/mpeg' }),
  new File(['c'], 'invoice.pdf', { type: 'application/pdf' }),
  { mediaType: 'application/pdf', data: Uint8Array.of(4), filename: 'report.pdf' },
];
const output = z.object({ total: z.int() });
let count = 0;
const storage = memoryStorage();
const model = {
  async doGenerate({ prompt, tools, responseFormat }) {
    count++;
    if (count === 1 || count === 4) {
      assert.ok(!JSON.stringify(prompt).includes('image/png'));
      assert.equal(responseFormat, undefined);
      return { content: [{ type: 'text', text: 'next' }] };
    }
    const attached = prompt.filter(m => m.role === 'user' && m.content.some(p => p.type === 'file'));
    assert.equal(attached.length, 1);
    const text = attached[0].content[0].text;
    assert.ok(tools);
    assert.equal(text, 'How much?');
    assert.match(prompt[0].content, /Answer in JSON/);
    const file = attached[0].content[1];
    assert.deepEqual(file.data.data, Uint8Array.of(1, 2, 3));
    assert.equal(file.mediaType, 'image/png');
    assert.deepEqual(
      attached[0].content.slice(2).map(p => [p.mediaType, p.filename, p.data.data[0]]),
      [
        ['audio/wav', 'first.wav', 97],
        ['audio/mpeg', undefined, 98],
        ['application/pdf', 'invoice.pdf', 99],
        ['application/pdf', 'report.pdf', 4],
      ],
    );
    file.data.data.fill(0);
    assert.equal(responseFormat.schema.properties.total.type, 'integer');
    const part =
      count === 2
        ? { type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }
        : { type: 'text', text: '{"total":20000,"extra":1}' };
    return { content: [part], usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } } };
  },
};
const { turn, logger: diagnostics } = capture();
const thread = createAgent({ logger: diagnostics, model, tools: { tables } });
const hello = await thread.run('Hello', { storage });
const { threadId } = hello;
assert.equal(hello.output, 'next');
const answer = await thread.run('How much?', { threadId, storage, files, output, instructions: 'Answer in JSON' });
assert.deepEqual(answer.output, { total: 20000 });
assert.equal(turn.totalTokens, 6);
assert.deepEqual(answer.usage, { requests: 2, inputTokens: 4, outputTokens: 2, totalTokens: 6 });
const savedAnswer = await thread.restore(threadId, { storage, output });
assert.deepEqual(savedAnswer.output, answer.output);
// Python can serialize a negative zero that JSON.stringify writes as 0.
const signed = await storage.load(threadId);
signed.messages.at(-1).content = '{"total":-0.0}';
const signedReply = await thread.restore(threadId, {
  storage: { load: async () => signed, save: assert.fail },
  output,
});
assert.equal(signedReply.output.total, -0);
assert.equal(savedAnswer.history.at(-1).content, JSON.stringify(answer.output));
assert.equal((await thread.restore(threadId, { storage })).output, JSON.stringify(answer.output));
assert.deepEqual(savedAnswer.usage, {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
});
assert.ok(!JSON.stringify(await storage.load(threadId)).includes('usage'));
assert.deepEqual(calls, [4]);
assert.ok(!/extra|image\/png/.test(JSON.stringify(await storage.load(threadId))));
assert.equal((await thread.run('Next', { threadId, storage })).output, 'next');
// Identical JSON text is only a typed answer on a turn saved with an output schema.
{
  let allowed = true;
  const lookup = tool({
    description: 'Get price',
    enabled: () => allowed,
    inputSchema: z.object({}),
    outputSchema: z.number(),
    execute: assert.fail,
  });
  const chat = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text: '{"total":12}' }] };
      },
    },
    tools: { lookup },
  });
  const first = await chat.stream('Price?', { storage, output }).result;
  const id = first.threadId;
  const before = await storage.load(id);
  const typed = await chat.restore(id, { storage, output });
  assert.deepEqual(typed.output, first.output);
  const changesValue = output.transform(({ total }) => ({ total: total + 1 }));
  await assert.rejects(chat.restore(id, { storage, output: changesValue }), { reason: 'thread_conflict' });
  assert.deepEqual(await storage.load(id), before);
  await chat.run('Show the JSON as text', { storage, threadId: id });
  assert.equal((await chat.restore(id, { storage })).output, '{"total":12}');
  await assert.rejects(chat.restore(id, { storage, output }), { reason: 'thread_conflict' });
  // A default supplied by the app can be exactly halfway between two decimal strings.
  const measured = z.object({ total: z.number(), measurement: z.number().default(1 + 2 ** -17) });
  const saved = await chat.run('Price?', { storage, output: measured });
  assert.equal(saved.output.measurement, 1 + 2 ** -17);
  assert.deepEqual((await chat.restore(saved.threadId, { storage, output: measured })).output, saved.output);
  const latest = await chat.run('Price?', { storage, output });
  const revoked = output.refine(async () => {
    allowed = false;
    return true;
  });
  await assert.rejects(chat.restore(latest.threadId, { storage, output: revoked }), /Access denied/);
}

const replies = ['{}', '{"total":20000}'];
const repair = createAgent({
  tools: { tables },
  model: {
    async doGenerate({ tools }) {
      assert.equal(tools.length, replies.length - 1);
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  },
});
assert.deepEqual((await repair.run('price', { output })).output, { total: 20000 });
// An application failure is not a malformed tool argument.
for (const fail of [
  () => {
    throw new TypeError('offline');
  },
  async () => {
    throw new TypeError('offline');
  },
]) {
  const lookup = tool({
    description: 'Find a table',
    inputSchema: z.object({}).refine(fail),
    outputSchema: z.number(),
    execute: assert.fail,
  });
  const steps = [
    { type: 'tool-call', toolName: 'lookup', input: '{}' },
    { type: 'text', text: 'Done' },
  ];
  const model = {
    async doGenerate() {
      return { content: [steps.shift()] };
    },
  };
  await assert.rejects(createAgent({ model, tools: { lookup } }).run('Find a table'), /offline/);
  assert.equal(steps.length, 1);
}

// Structured answers cannot round an ID, hide duplicate fields or save a transformed non-finite value.
for (const [text, field] of [
  ['{"id":9007199254740993}', z.number()],
  ['{"id":1,"id":2}', z.number()],
  ['{"id":"NaN"}', z.string().transform(Number)],
  ['{"id":"9007199254740993"}', z.string().transform(Number)],
]) {
  const model = {
    async doGenerate() {
      return { content: [{ type: 'text', text }] };
    },
  };
  const storage = memoryStorage();
  const newThreadId = crypto.randomUUID();
  await assert.rejects(
    createAgent({ model }).run('Which ID?', { output: z.object({ id: field }), storage, newThreadId }),
  );
  assert.equal(await storage.load(newThreadId), undefined);
}

// A host validator failure cannot be repaired by another model call.
let attempts = 0;
const valid = createAgent({
  model: {
    async doGenerate() {
      attempts++;
      return { content: [{ type: 'text', text: '{"total":1}' }] };
    },
  },
});
const broken = output.refine(() => {
  throw new Error('validator failed');
});
await assert.rejects(valid.run('price', { output: broken }), Error);
assert.equal(attempts, 1);
for (const text of ['{"total":"1"}', 'bad', '']) {
  const agent = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text }] };
      },
    },
  });
  await assert.rejects(agent.run('price', { output }), Error);
}
assert.equal(count, 4);
const bulk = createAgent({
  model: {
    async doGenerate({ prompt }) {
      const parts = prompt[1].content.slice(1);
      assert.equal(parts.length, 18);
      assert.equal(parts[0].data.data.length, 4194305);
      return { content: [{ type: 'text', text: 'ok' }] };
    },
  },
});
assert.equal(
  (
    await bulk.run('bulk', {
      files: [{ mediaType: 'image/png', data: new Uint8Array(4194305) }, ...Array(17).fill(files[0])],
    })
  ).output,
  'ok',
);
await assert.rejects(bulk.run('bad', { files: [new Blob(['x'])] }), /media type/);

for (const filename of ['', '  ', '\u0085', '\u001c', 123, null])
  await assert.rejects(bulk.run('bad', { files: [{ ...files[0], filename }] }), /filename/);
await assert.rejects(bulk.run('bad', { files: [new File(['x'], '', { type: 'image/png' })] }), /filename/);

// A host can supply public screen data without exposing private services.
{
  const seen = [];
  const agent = createAgent({
    tools: { tables },
    model: {
      async doGenerate({ prompt }) {
        seen.push(JSON.stringify(prompt));
        if (seen.length === 1) return { content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }] };
        return { content: [{ type: 'text', text: '20000' }] };
      },
    },
  });
  const result = await agent.run('For these guests?', {
    storage,
    instructions: 'Quote in JPY',
    ephemeral: { screen: 'Table-42', clock: 'app-clock' },
    timeZone: 'Asia/Tokyo',
    context: { key: 'private-key' },
  });
  assert.equal(result.output, '20000');
  assert.equal(seen.length, 2);
  for (const input of seen) {
    assert.match(input, /Quote in JPY/);
    assert.match(input, /Table-42/);
    assert.match(input, /Asia\/Tokyo/);
    assert.match(input, /app-clock/);
    assert.doesNotMatch(input, /private-key/);
  }
  const threadId = result.threadId;
  assert.doesNotMatch(JSON.stringify(await storage.load(threadId)), /Table-42|Quote in JPY|Asia\/Tokyo/);
  await assert.rejects(agent.handle(new Request('https://example.org/chat'), { history: [] }), TypeError);
  for (const timeZone of ['Invalid/Zone', '+04:00', '-04:00', '\u221204:00']) {
    await assert.rejects(agent.run('Again', { timeZone }), RangeError);
  }
  await assert.rejects(agent.run('Again', { threadId, storage, ephemeral: { text: 'a'.repeat(16384) } }), Error);

  assert.equal(seen.length, 2);
  await agent.run('Again', { threadId, storage });
  assert.doesNotMatch(seen.at(-1), /Table-42|Quote in JPY|Asia\/Tokyo/);
  const rules = '業'.repeat(8192);
  assert.equal((await agent.run('Rules', { instructions: rules })).status, 'completed');
  assert.ok(seen.at(-1).includes(rules));
}

{
  const agent = createAgent({
    model: {
      async doGenerate() {
        return {
          content: [{ type: 'text', text: 'ok' }],
          usage: { inputTokens: { total: 4 }, outputTokens: { total: -1 } },
        };
      },
    },
  });
  assert.deepEqual((await agent.run('Hello')).usage, {
    requests: 1,
    inputTokens: 4,
    outputTokens: undefined,
    totalTokens: undefined,
  });
}

// A reported total can include billable work outside the input and output breakdown.
for (const [output, total, expected] of [
  [2, 12, 12],
  [2, 2, 5],
  [2, -1, undefined],
  [2, '12', undefined],
  [undefined, 12, 12],
  [null, 12, 12],
  [undefined, 2, undefined],
]) {
  const agent = createAgent({
    model: {
      async doGenerate() {
        return {
          content: [{ type: 'text', text: 'ok' }],
          usage: { inputTokens: { total: 3 }, outputTokens: { total: output }, raw: { total_tokens: total } },
        };
      },
    },
  });
  assert.equal((await agent.run('Hello')).usage.totalTokens, expected);
  if (expected !== undefined) assert.equal((await agent.run('Hello', { tokenBudget: 1 })).usage.totalTokens, expected);
}

// A provider reporting unsupported files cannot dispatch a call based on those files.
{
  calls.length = 0;
  const vision = createAgent({
    model: {
      async doGenerate() {
        return {
          content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }],
          warnings: [{ type: 'unsupported', feature: 'mp3' }],
        };
      },
    },
    tools: { tables },
  });
  await assert.rejects(vision.run('Seats?', { files, output: z.string() }), /object output/);
  await assert.rejects(vision.run('Seats?', { files }), { reason: 'error' });
  assert.deepEqual(calls, []);
}

// Preserve original arguments in history and apply asynchronous transforms once.
{
  let transforms = 0;
  const seats = tool({
    description: 'Include the host',
    inputSchema: z.object({
      guests: z.int().transform(async n => {
        transforms++;
        return n + 1;
      }),
    }),
    outputSchema: z.int(),
    execute: ({ guests }) => guests,
  });
  const replies = [
    { type: 'tool-call', toolName: 'seats', input: '{"guests":2}' },
    { type: 'text', text: '3 seats' },
  ];
  const model = {
    async doGenerate({ prompt }) {
      if (replies.length === 1) {
        assert.deepEqual(prompt.at(-2).content[0].input, { guests: 2 });
        assert.equal(prompt.at(-1).content[0].output.value, 3);
      }
      return { content: [replies.shift()] };
    },
  };
  const answer = await createAgent({ model, tools: { seats } }).run('How many seats for two guests plus the host?');
  assert.equal(answer.output, '3 seats');
  assert.equal(transforms, 1);
}

// Schema repair keeps tools available. Malformed calls still stop immediately.
{
  calls.length = 0;
  const replies = [
    { type: 'tool-call', toolName: 'tables', input: '{"guests":"privateNote"}' },
    { type: 'tool-call', toolName: 'tables', input: '{"guests":4}' },
    { type: 'text', text: '{"total":20000}' },
  ];
  const model = {
    async doGenerate({ prompt, tools }) {
      assert.ok(tools.length);
      assert.ok(!JSON.stringify(prompt).includes('privateNote'));
      // A provider may normalize its copy after accepting the request.
      if (replies.length === 3) tools[0].inputSchema.properties.guests.type = 'string';
      if (replies.length === 2) assert.match(prompt[0].content, /Wrong type: guests \(integer\)/);
      return { content: [replies.shift()] };
    },
  };
  const result = await createAgent({ model, tools: { tables } }).run('Price for four?', { output });
  assert.deepEqual(result.output, { total: 20000 });
  assert.deepEqual(calls, [4]);
}

{
  calls.length = 0;
  let attempts = 0;
  const model = {
    async doGenerate() {
      attempts++;
      return { content: [{ type: 'tool-call', toolName: 'tables', input: '{' }] };
    },
  };
  await assert.rejects(createAgent({ model, tools: { tables } }).run('Draft a booking', { output }), {
    reason: 'error',
  });
  assert.equal(attempts, 1);
  assert.deepEqual(calls, []);
}

{
  let classifications = 0;
  const routine = {
    async doGenerate({ prompt, tools }) {
      assert.equal(prompt.length, 2);
      assert.deepEqual(tools, []);
      const tier = classifications++ === 0 ? 'advanced' : 'reasoning';
      return {
        content: [{ type: 'text', text: JSON.stringify({ tier, confidence: 1 }) }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  };
  function reply(text) {
    return {
      async doGenerate() {
        return { content: [{ type: 'text', text }] };
      },
    };
  }
  const model = { routine, reasoning: reply('comparison'), advanced: reply('plan') };
  assert.throws(() => createAgent({ model: { ...model, routine: { ...routine, reviewer: unused } } }), /reviewer/);
  assert.throws(() => createAgent({ model: routine, router: routine }), /router/);
  assert.throws(() => createAgent({ model, router: {} }), /router/);
  assert.throws(() => createAgent({ model, router: { ...routine, reviewer: unused } }), /reviewer/);
  const agent = createAgent({ model });
  const storage = memoryStorage();
  const result = await agent.run('Plan a week', { storage });
  assert.equal(result.output, 'plan');
  assert.deepEqual(result.usage, {
    requests: 2,
    inputTokens: undefined,
    outputTokens: undefined,
    totalTokens: undefined,
  });
  assert.equal((await agent.run('Compare two menus', { storage, threadId: result.threadId })).output, 'comparison');
  await assert.rejects(agent.run('Tables for four?', { tokenBudget: 3 }), { limitReason: 'token_budget' });
  assert.equal(classifications, 3);
}

{
  // A separate router receives only the new question. The selected model handles tools and the answer.
  const entries = [];
  const questions = [];
  const router = {
    async doGenerate({ prompt, tools, responseFormat, abortSignal }) {
      questions.push(prompt.at(-1).content[0].text);
      assert.equal(prompt.length, 2);
      assert.deepEqual(prompt[1].content, [{ type: 'text', text: questions.at(-1) }]);
      assert.doesNotMatch(JSON.stringify(prompt), /private|tables|20000/);
      assert.deepEqual(tools, []);
      assert.equal(responseFormat, undefined);
      assert.equal(abortSignal, controller.signal);
      return {
        content: [{ type: 'text', text: '{"tier":"routine","confidence":1}' }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  };
  const routine = {
    async doGenerate({ prompt, tools }) {
      const part =
        prompt.at(-1).role === 'tool'
          ? { type: 'text', text: '{"total":20000}' }
          : { type: 'tool-call', toolName: tools[0].name, input: '{"guests":4}' };
      return { content: [part], usage: { inputTokens: { total: 4 }, outputTokens: { total: 1 } } };
    },
  };
  const controller = new AbortController();
  const model = { routine, reasoning: unused, advanced: unused };
  const record = entry => entries.push(entry);
  const logger = { debug: record, info: record, warn: record, error: record };
  const agent = createAgent({ model, router, tools: { tables }, logger });
  const access = { storage: memoryStorage(), signal: controller.signal };
  const first = await agent.run('For four?', {
    ...access,
    files,
    output,
    instructions: 'private rules',
    ephemeral: { secret: 'private' },
  });
  assert.deepEqual(first.output, { total: 20000 });
  assert.deepEqual(first.usage, { requests: 3, inputTokens: 10, outputTokens: 3, totalTokens: 13 });
  assert.deepEqual(
    entries.filter(e => e.event === 'generate').map(e => e.tier),
    [undefined, 'routine', 'routine'],
  );
  const saved = { ...access, threadId: first.threadId };
  await agent.restore(first.threadId, { storage: access.storage });
  await assert.rejects(agent.run('Again?', { ...saved, tokenBudget: 3 }), { limitReason: 'token_budget' });
  assert.deepEqual(questions, ['For four?', 'Again?']);
}

{
  const entries = [];
  const record = entry => entries.push(entry);
  const logger = { debug: record, info: record, warn: record, error: record };
  const classifications = routing.map(test => test.response);
  const routine = {
    async doGenerate({ prompt }) {
      const classifying = prompt[0].content.includes('Classify the difficulty');
      return { content: [{ type: 'text', text: classifying ? classifications.shift() : 'OK' }] };
    },
  };
  const reply = {
    async doGenerate() {
      return { content: [{ type: 'text', text: 'OK' }] };
    },
  };
  const agent = createAgent({ model: { routine, reasoning: reply, advanced: reply }, logger });
  for (const { expected } of routing) {
    assert.equal((await agent.run('Question')).output, 'OK');
    const event = entries.find(event => event.event === 'routing');
    const { classification, tier, confidence = null } = event;
    assert.deepEqual({ classification, tier, confidence }, expected);
    assert.equal(entries.filter(event => event.event === 'routing').length, 1);
    assert.equal(entries.filter(event => event.event === 'generate' && event.purpose === 'classify').length, 1);
    entries.length = 0;
  }
}

{
  const entries = [];
  const record = entry => entries.push(entry);
  const logger = { debug: record, info: record, warn: record, error: record };
  const routine = {
    async doGenerate({ prompt }) {
      const classifying = prompt[0].content.includes('Classify the difficulty');
      return {
        content: [{ type: 'text', text: classifying ? '{"tier":"routine","confidence":1}' : '' }],
      };
    },
  };
  const reasoning = {
    async doGenerate() {
      return { content: [{ type: 'text', text: 'OK' }] };
    },
  };
  const agent = createAgent({ model: { routine, reasoning, advanced: reasoning }, logger });
  assert.equal((await agent.run('Question')).output, 'OK');
  assert.deepEqual(
    entries.filter(event => event.event === 'generate').map(({ purpose, tier }) => ({ purpose, tier })),
    [
      { purpose: 'classify', tier: 'routine' },
      { purpose: undefined, tier: 'routine' },
      { purpose: undefined, tier: 'reasoning' },
    ],
  );
}

// Invalid router content still counts toward usage and selects the fallback tier.
{
  const usage = { inputTokens: { total: 3 }, outputTokens: { total: 1 } };
  const router = {
    async doGenerate() {
      return {
        content: [{ type: 'text', text: '{"tier":"advanced","confidence":1}' }],
        finishReason: { unified: 'tool-calls' },
        usage,
      };
    },
  };
  const reasoning = { doGenerate: async () => ({ content: [{ type: 'text', text: 'OK' }], usage }) };
  const agent = createAgent({ model: { routine: unused, reasoning, advanced: unused }, router });
  const result = await agent.run('Question');
  assert.equal(result.output, 'OK');
  assert.equal(result.usage.totalTokens, 8);
}
