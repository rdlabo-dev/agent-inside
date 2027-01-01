import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import fixtures from './read-facts.json' with { type: 'json' };
import checks from './plugins.json' with { type: 'json' };

const { threadId, measurements, cases, invalidIds, badResults, costDescription, boxCountDescription } = fixtures;
const selection = fixtures.selection.map(row => ({ field: 'count', ...row }));

// Each batch of reads is proposed on a separate model request.
async function journey(row, plugins, access) {
  const { field, reads, mixed, maxSteps, undescribed, resumed, tokens, tokenBudget, shape } = row;
  const { question, description } = measurements[field];
  const values = reads.flat();
  const calls = [];
  const requests = [];
  const output = row.nullable || values.includes(null) ? z.number().nullable() : z.number();
  const cost = z.int().describe(row.itemSchema ? description : costDescription);
  const fields = shape ? { label: z.string().describe('Product name'), cost } : {};
  const value = shape === 'array' && values.flat().includes(null) ? output.optional() : output;
  const item = z.object({ ...fields, [field]: undescribed ? value : value.describe(description) });
  let outputSchema = item;
  if (shape === 'array') outputSchema = z.array(row.itemSchema ? item.meta(row.itemSchema) : item);
  if (shape === 'items')
    outputSchema = z.object({ items: z.array(item), count: z.int().describe(boxCountDescription) });

  function reading(n, slot) {
    if (mixed === 'price' && !slot) return { cost: n };
    if (!shape) return { [field]: n };
    if (shape === 'box') return { ...fixtures.box, count: n };
    const items = n.map(value => (value === null ? fixtures.box : { ...fixtures.box, count: value }));
    return shape === 'items' ? { items, count: items.length } : items;
  }

  if (row.schemaError || row.refreshes || row.middleSchema) {
    const converter = outputSchema['~standard'].jsonSchema;
    const original = converter.output;
    converter.output = options => {
      if (row.middleSchema) {
        const schema = original(options);
        if (calls.length === 1) {
          if (row.middleSchema === 'changed') schema.properties[field].description = 'Count of cases';
          else schema.properties = Object.fromEntries(Object.entries(schema.properties).reverse());
        }
        return schema;
      }
      if (row.refreshes) {
        if (calls.length) row.refreshes.push(calls.length);
        return original(options);
      }
      if (calls.length && ['unicode', 'changed'].includes(row.schemaError)) {
        const schema = original(options);
        schema.properties[field].description = row.schemaError === 'changed' ? 'Updated' : '\ud800';
        return schema;
      }
      if (calls.length) throw Error('failed schema refresh');
      return original(options);
    };
  }
  let prior = resumed;
  const definition = {
    description: 'Read a measurement',
    enabled: () => access?.allowed ?? true,
    inputSchema: z.object({ slot: row.transform ? z.number().transform(n => n + 1) : z.number() }),
    outputSchema,
    execute({ slot }) {
      calls.push(slot);
      if (row.transform) slot--;
      if (access?.when === 'read') access.allowed = false;
      const result = reading(prior ? fixtures.previousCount : values[slot], slot);
      if (!Array.isArray(result)) result.privateTag = 'must-never-cross';
      return result;
    },
  };
  const measure = tool(definition);
  const price = z.object({ cost });
  if (row.priceLabels) {
    const converter = price['~standard'].jsonSchema;
    const original = converter.output;
    converter.output = options => {
      const schema = original(options);
      schema.properties.cost.description = row.priceLabels[calls.length];
      return schema;
    };
  }
  const another = mixed === 'price' ? tool({ ...definition, outputSchema: price }) : measure;
  const model = {
    async doGenerate(options) {
      if (prior && calls.length) return { content: [{ type: 'text', text: 'Earlier answer' }] };
      const batch = prior ? [fixtures.previousCount] : reads[requests.length];
      if (!prior) requests.push(JSON.parse(JSON.stringify(options)));
      if (!batch) return { content: [{ type: 'text', text: 'done' }] };
      // A custom model cannot change the public definition used by the hook.
      options.tools.find(t => t.name === 'measure').description = 'tampered';
      const content = batch.map((_, i) => ({
        type: 'tool-call',
        toolCallId: 'read' + (calls.length + i),
        toolName: (mixed === 'price' ? calls.length + i === 0 : mixed && i) ? 'another' : 'measure',
        input: JSON.stringify({ slot: calls.length + i }),
      }));
      const usage = tokens == null ? undefined : { inputTokens: { total: tokens }, outputTokens: { total: 0 } };
      return { content, usage };
    },
  };
  const limits = maxSteps ? { maxSteps } : undefined;
  const hidden = tool({ ...definition, description: 'must-never-cross', enabled: false });
  const tools = { measure, another, hidden };
  const agent = createAgent({ model, tools, limits, ...(plugins.length && { plugins }) });
  const storage = memoryStorage();
  if (prior) {
    await createAgent({ model, tools }).run('Earlier question', { storage, newThreadId: threadId });
    calls.length = 0;
    prior = false;
  }
  const run = agent.run(question, resumed ? { storage, threadId } : { storage, newThreadId: threadId, tokenBudget });
  if (tokenBudget || row.schemaError === 'required') {
    await assert.rejects(run, tokenBudget ? { reason: 'limit', limitReason: 'token_budget' } : /failed schema refresh/);
    assert.equal(requests.length, 1);
    assert.deepEqual(calls, [0]);
    return { requests, saved: await storage.load(threadId) };
  }
  if (access) {
    await assert.rejects(run, /access denied|permission|forbidden/i);
    assert.equal(requests.length, 1);
    assert.deepEqual(calls, [0]);
    return;
  }
  const result = await run;
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'done');
  assert.equal(requests.length, reads.length + 1);
  assert.equal(result.usage.requests, requests.length);
  const executed = row.executed ?? values;
  assert.deepEqual(
    calls,
    executed.map((_, slot) => (row.transform ? slot + 1 : slot)),
  );
  const saved = await storage.load(result.threadId);
  if (row.transform) assert.equal(saved.messages.at(-1).tools, undefined);
  else
    assert.deepEqual(
      saved.messages.at(-1).tools.map(t => t.output),
      executed.map((n, slot) => reading(n === 0 ? 0 : n, slot)),
    );
  assert.doesNotMatch(JSON.stringify([requests, saved]), /must-never-cross/);
  return { saved, requests };
}

function plugin(id, beforeGenerate) {
  return { id, hooks: { beforeGenerate } };
}

const other = plugin('other2', () => undefined);
for (const plugins of [
  [other, { ...other }],
  [{ id: other.id }],
  [{ id: other.id, hooks: null }],
  [plugin('other', true)],
  ...invalidIds.map(id => [{ ...other, id }]),
]) {
  assert.throws(() => createAgent({ model: { doGenerate: assert.fail }, plugins }), TypeError);
}

// Keep the original single-field, mixed, nullable and list journeys. A trusted
// plugin sees complete, projected reads, including strings and other columns.
// Unverified, changed or incomplete batches are never presented as fresh.
for (const row of [...cases, ...selection, ...checks.unverified, ...checks.repeated, checks.changing]) {
  const snapshots = [];
  const observe = plugin('observe', input => {
    const reads = input.getReads();
    snapshots.push({ input, reads, again: input.getReads() });
    if (reads.length) return { notes: reads.map((_, readIndex) => ({ readIndex, text: 'slot ' + readIndex })) };
  });
  const actual = await journey(row, [other, observe]);
  assert.equal(snapshots.length, actual.requests.length);
  for (const [i, { input, reads, again }] of snapshots.entries()) {
    const count = row.reads.slice(0, i).flat().length;
    const fresh = row.fresh?.[i] ?? (row.executed || row.schemaError || row.transform ? 0 : count);
    assert.deepEqual(Reflect.ownKeys(input).sort(), ['answerOnly', 'getReads', 'question', 'step', 'tools']);
    assert.equal(input.question, measurements[row.field].question);
    assert.equal(input.step, i);
    assert.equal(input.answerOnly, count >= (row.maxSteps ?? 5));
    assert.deepEqual(
      input.tools.map(t => t.name),
      input.answerOnly ? [] : ['measure', 'another'],
    );
    assert.equal(reads.length, fresh);
    assert.deepEqual(again, reads);
    assert.throws(input.getReads);
    assert.doesNotMatch(JSON.stringify([input, reads]), /must-never-cross|tampered/);
    for (const tool of [...input.tools, ...reads.map(r => r.tool)]) {
      assert.deepEqual(Reflect.ownKeys(tool).sort(), ['description', 'inputSchema', 'name', 'outputSchema']);
      assert.ok(tool.inputSchema.properties.slot && tool.outputSchema);
    }
    if (!fresh) continue;
    // The answer-only refresh, not the intermediate catalog, describes this result.
    if (row.priceLabels) assert.equal(reads[0].tool.outputSchema.properties.cost.description, row.priceLabels[i]);
    const records = actual.saved.messages.at(-1).tools;
    const outputs = actual.requests[i].prompt.filter(m => m.role === 'tool').slice(-fresh);
    for (const [j, read] of reads.entries()) {
      const { name, output } = records[j];
      assert.deepEqual(Reflect.ownKeys(read).sort(), ['args', 'result', 'tool']);
      assert.equal(read.tool.name, name);
      assert.deepEqual(read.args, { slot: j });
      assert.deepEqual(read.result, output);
      const part = outputs[j].content[0];
      assert.equal(part.output.type, 'text');
      const [raw, ...notes] = part.output.value.split('\n');
      assert.deepEqual(notes, ['slot ' + j]);
      part.output = { type: 'json', value: JSON.parse(raw) };
    }
  }
  // Removing only fresh notes restores every byte of the control, including
  // saved lookups, original evidence, earlier turns and untouched results.
  assert.deepEqual(actual, await journey(row, []));
}

// Repeated calls to the same tool must carry the definition the model saw
// at each call, even when the next tool menu changes or disappears.
for (const maxSteps of [2, 3]) {
  const { units, heights, question } = checks.prices;
  const offered = [],
    snapshots = [];
  const fields = z.strictObject({ height: z.int() });
  const inputSchema = {
    '~standard': {
      ...fields['~standard'],
      jsonSchema: {
        input() {
          return { type: 'object', properties: { height: { type: 'integer', description: units[offered.length] } } };
        },
      },
    },
  };
  const quote = tool({
    description: 'Quote shipping',
    inputSchema,
    outputSchema: z.number(),
    execute: () => 7,
  });
  const model = {
    async doGenerate({ tools }) {
      const height = heights[offered.length];
      const property = tools[0]?.inputSchema.properties.height;
      offered.push(property?.description);
      if (property) property.description = 'edited by provider';
      if (!height) return { content: [{ type: 'text', text: 'Quoted' }] };
      return { content: [{ type: 'tool-call', toolName: 'quote', input: JSON.stringify({ height }) }] };
    },
  };
  const inspect = plugin('compare', ({ getReads }) => {
    snapshots.push(getReads().map(r => [r.args.height, r.tool.inputSchema.properties.height.description]));
  });
  await createAgent({ model, tools: { quote }, plugins: [inspect], limits: { maxSteps } }).run(question);
  assert.deepEqual(offered, [units[0], units[1], maxSteps === 2 ? undefined : units[2]]);
  const expected = heights.map((height, i) => [height, units[i]]);
  assert.deepEqual(snapshots, [[], expected.slice(0, 1), expected]);
}

const [pair] = cases;
const baseline = await journey(pair, []);
assert.equal(JSON.stringify(await journey(pair, [other, { id: 'empty', hooks: {} }])), JSON.stringify(baseline));

function onFollowUp(id, fn) {
  return plugin(id, input => (input.step ? fn(input) : undefined));
}

// Intersect tool subsets but give both callbacks the original view. Notes and
// context follow registration order, even for the same read.
const combined = checks.composition.map((change, i) => ({ ...change, text: fixtures.conflict[i] }));
for (const order of [combined, combined.toReversed()]) {
  const snapshots = [];
  const plugins = order.map(({ id, tools: activeTools, context, text }) =>
    onFollowUp(id, input => {
      snapshots.push([id, input.tools.map(t => t.name), input.getReads()]);
      return { activeTools, context, notes: [{ readIndex: 0, text }] };
    }),
  );
  const actual = await journey(pair, plugins);
  const reply = actual.requests[1];
  assert.equal(snapshots.length, 2);
  assert.deepEqual(
    snapshots.map(([id, names]) => [id, names]),
    order.map(p => [p.id, ['measure', 'another']]),
  );
  assert.deepEqual(snapshots[0][2], snapshots[1][2]);
  assert.deepEqual(
    reply.tools.map(t => t.name),
    ['measure'],
  );
  assert.equal(
    reply.prompt[1].content[0].text,
    'Context:\n' + order.map(p => p.context).join('\n') + '\n\n' + measurements.count.question,
  );
  const parts = reply.prompt.filter(m => m.role === 'tool').map(m => m.content[0].output);
  const [raw, ...notes] = parts[0].value.split('\n');
  assert.deepEqual(JSON.parse(raw), { count: 4 });
  assert.deepEqual(
    notes,
    order.map(p => p.text),
  );
  assert.deepEqual(parts[1], { type: 'json', value: { count: 3 } });
  assert.deepEqual(actual.saved, baseline.saved);
}

for (const groups of [[[]], [['another'], ['measure']]]) {
  const plugins = groups.map((activeTools, i) => onFollowUp('only' + i, () => ({ activeTools })));
  const actual = await journey(pair, plugins);
  assert.deepEqual(actual.requests[1].tools, []);
}

// A saved result is never fresh, and an answer-only request cannot reopen a tool.
const stale = plugin('prior', ({ step }) =>
  step ? undefined : { context: 'ignore', notes: [{ readIndex: 0, text: 'prior' }] },
);
const resumed = cases.find(c => c.resumed);
assert.deepEqual(await journey(resumed, [stale]), await journey(resumed, []));
const answer = cases.find(c => c.maxSteps === 1);
const reopen = onFollowUp('reopen', () => ({ activeTools: ['measure'], context: 'ignore' }));
assert.deepEqual(await journey(answer, [reopen]), await journey(answer, []));

// Count only post-lookup schema refreshes. A metadata-only callback does
// none. Both readers share the first lookup's refresh within this inference.
{
  const row = { ...answer, refreshes: [] };
  const seen = [];
  function inspect({ getReads }) {
    seen.push(row.refreshes.length);
    getReads();
    getReads();
    seen.push(row.refreshes.length);
  }
  const plain = await journey(row, [other]);
  assert.deepEqual(row.refreshes, []);
  assert.deepEqual(await journey(row, [onFollowUp('first', inspect), onFollowUp('second', inspect)]), plain);
  assert.deepEqual(seen, [0, 1, 1, 1]);
}

// A failed or partial proposal cannot suppress a valid one in either order.
async function checkIsolation(row, failures) {
  const good = onFollowUp('good', input => {
    const [{ result, args }] = input.getReads();
    const text = JSON.stringify([input.tools[0], result, args]);
    return { context: 'Confirmed', notes: [{ readIndex: 0, text }] };
  });
  const plain = await journey(row, []);
  const expected = await journey(row, [good]);
  assert.notDeepEqual(expected, plain);
  for (const callback of failures) {
    const broken = onFollowUp('broken', callback);
    assert.deepEqual(await journey(row, [broken]), plain);
    assert.deepEqual(await journey(row, [broken, good]), expected);
    assert.deepEqual(await journey(row, [good, broken]), expected);
  }
}

const invalid = [
  { activeTools: ['measure', 'hidden'] },
  { activeTools: ['missing'] },
  { activeTools: 'measure' },
  { activeTools: Array(1) },
  { context: 'x'.repeat(65536) },
  { context: '🌍'.repeat(4097) },
  { context: '\ud800' },
  { '\ud800': 'invalid key' },
  { notes: [null] },
  { notes: [{ readIndex: 0, text: '\ud800' }] },
  ...checks.invalidIndices.map(readIndex => ({ notes: [{ readIndex, text: 'bad index' }] })),
  ...checks.invalidNotes.map(note => ({ notes: [{ readIndex: 0, text: 'valid' }, note] })),
];
let conversions = 0;
await checkIsolation(pair, [
  ...badResults.map(result => () => result),
  ...invalid.map(result => () => ({ context: 'discard', ...result })),
  () => {
    throw Error('failed');
  },
  async () => ({ context: 'too late' }),
  async () => {
    throw Error('late failure');
  },
  () => Object.create({ context: 'inherited' }),
  ...['then', 'catch'].map(key => () => ({
    context: 'discard',
    get [key]() {
      conversions++;
      throw Error('unexpected property access');
    },
  })),
  () => ({
    get context() {
      conversions++;
      return 'getter';
    },
  }),
  () => ({
    context: 'discard',
    toJSON() {
      conversions++;
      return { context: 'replace' };
    },
  }),
  input => {
    input.getReads()[0].result.count = 0;
  },
  input => {
    input.getReads()[0].args.slot = 3;
  },
  input => {
    input.tools[0].inputSchema.properties.slot = {};
  },
  input => {
    input.tools[0].outputSchema.properties.count.description = 'mutated';
  },
]);
assert.equal(conversions, 0);

// A promise from another realm fails instanceof Promise. Its rejection
// must still be consumed, including under Node's warning-only mode.
const escaped = [];
function onRejected(reason) {
  escaped.push(reason);
}
process.on('unhandledRejection', onRejected);
try {
  await checkIsolation(pair, [runInNewContext('(async () => { throw Error("cross-realm rejection"); })')]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(escaped, []);
} finally {
  process.off('unhandledRejection', onRejected);
}

// A retained callback must expire before even the next plugin is entered.
let late;
let expired = 0;
await journey(pair, [
  plugin('keep', ({ getReads }) => {
    late = getReads;
  }),
  plugin('check', () => {
    try {
      late();
    } catch {
      expired++;
    }
  }),
]);
assert.equal(expired, 2);
assert.throws(late);

const { revoked, budget } = fixtures;
for (const [when, expected] of Object.entries(revoked.seen)) {
  const access = { when, allowed: true };
  const seen = [],
    released = [];
  const plugins = ['first', 'last'].map(name =>
    onFollowUp(name, ({ getReads }) => {
      seen.push(name);
      if (when === name) access.allowed = false;
      if (getReads().length) released.push(name);
    }),
  );
  await journey(revoked, plugins, access);
  assert.deepEqual(seen, expected);
  assert.deepEqual(
    released,
    expected.filter(id => id !== when),
  );
}

// A plugin cannot undo an observed loss of permission by catching it and
// immediately restoring the flag. Nothing further can reach the provider.
{
  const access = { allowed: true };
  const denied = [];
  const revoke = onFollowUp('revoke', ({ getReads }) => {
    for (const allowed of [false, true]) {
      access.allowed = allowed;
      try {
        getReads();
      } catch {
        denied.push(allowed);
      }
    }
  });
  const later = onFollowUp('later', () => {
    denied.push('invoked');
  });
  await journey(revoked, [revoke, later], access);
  assert.deepEqual(denied, [false, true]);
}

function annotate(reads, text) {
  return { notes: reads.map((_, readIndex) => ({ readIndex, text })) };
}
await checkIsolation(
  budget,
  fixtures.invalidLargeFacts.map(
    ([text, count]) =>
      input =>
        annotate(input.getReads(), text.repeat(count)),
  ),
);
const longText = 'x'.repeat(budget.factSize);
const sizes = [];
const large = onFollowUp('long', ({ getReads }) => {
  const reads = getReads();
  sizes.push(reads.length);
  return annotate(reads, longText);
});
const smaller = { ...budget, reads: [budget.reads[0].slice(0, -1)] };
assert.ok(JSON.stringify((await journey(smaller, [large])).requests.at(-1)).includes(longText));
assert.deepEqual(await journey(budget, [large]), await journey(budget, []));
assert.deepEqual(sizes, [3, 4]);

// The selector (65,517 bytes) and context (19 bytes) exactly fill the proposal budget.
{
  const { tool, copies, context } = checks.fullBudget;
  const { requests } = await journey(pair, [
    onFollowUp('empty', () => ({})),
    onFollowUp('select', () => ({ activeTools: Array(copies).fill(tool) })),
    onFollowUp('label', () => ({ context })),
  ]);
  assert.deepEqual(
    requests[1].tools.map(t => t.name),
    [tool],
  );
  assert.equal(requests[1].prompt[1].content[0].text, 'Context:\n' + context + '\n\n' + measurements.count.question);
}

// Structured retries may receive context. Files and screen data stay private.
{
  const { question, context, first, answer } = checks.structured;
  const seen = [];
  const inspect = plugin('format', input => {
    seen.push([input.question, input.step, input.answerOnly]);
    return { context };
  });
  const replies = [first, JSON.stringify(answer)];
  const model = {
    async doGenerate({ prompt }) {
      const [turn, file] = prompt.at(-1).content;
      assert.ok(turn.text.includes(context) && turn.text.includes('screen only'));
      assert.equal(file.type, 'file');
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  };
  const result = await createAgent({ model, plugins: [inspect] }).run(question, {
    ephemeral: { display: 'screen only' },
    files: [{ mediaType: 'image/png', data: new Uint8Array([1]) }],
    output: z.strictObject({ guests: z.int() }),
  });
  assert.deepEqual(result.output, answer);
  assert.deepEqual(seen, [
    [question, 0, false],
    [question, 1, true],
  ]);
}

// A model cannot restore a filtered action by mutating the request. Only
// the second proposal is previewed. Approval remains with the host.
{
  const { question, proposals, offered, approved } = checks.action;
  const seen = [],
    previews = [],
    writes = [],
    hooks = [];
  const reserve = tool({
    id: 'booking.reserve',
    description: 'Reserve seats',
    inputSchema: z.object({ guests: z.int() }),
    outputSchema: z.string(),
    preview({ guests }) {
      previews.push(guests);
      return { summary: 'Reserve?', revision: '1', changes: { guests } };
    },
    execute({ guests }) {
      writes.push(guests);
      return 'Booked';
    },
  });
  const model = {
    async doGenerate({ tools }) {
      const guests = proposals[seen.length];
      seen.push(tools.map(t => t.name));
      if (!tools.length) tools.push({ name: 'reserve' });
      return {
        content: [{ type: 'tool-call', toolCallId: 'change', toolName: 'reserve', input: JSON.stringify({ guests }) }],
      };
    },
  };
  const limit = plugin('limit', input => {
    hooks.push(input.step);
    if (!input.step) return { activeTools: [] };
  });
  const agent = createAgent({ model, tools: { reserve }, version: '1', plugins: [limit] });
  const storage = memoryStorage();
  const offer = await agent.run(question, { storage });
  assert.equal(offer.status, 'pending');
  assert.deepEqual(seen, offered);
  assert.deepEqual(previews, approved);
  assert.deepEqual(writes, []);
  await agent.run({ storage, action: 'approve', actionId: offer.actionId });
  assert.deepEqual(writes, approved);
  assert.deepEqual(hooks, [0, 1]);
}

// A cached read becomes ineligible if the public schema changes while suspended.
{
  const priceLabels = ['Per pack', 'Per pack'];
  const row = { field: 'count', reads: [[4]], mixed: 'price', priceLabels };
  const plain = await journey(row, []);
  const seen = [];
  const first = {
    ...onFollowUp('inspect', async ({ getReads }) => {
      seen.push(getReads().length);
      await Promise.resolve();
      priceLabels[1] = 'Per item';
      seen.push(getReads().length);
      return { notes: [{ readIndex: 0, text: 'Per pack' }] };
    }),
    timeoutMs: 1000,
  };
  const second = onFollowUp('observe', ({ getReads }) => {
    seen.push(getReads().length);
  });
  const actual = await journey(row, [first, second]);
  assert.deepEqual(seen, [1, 0, 0]);
  assert.deepEqual(actual, plain);
}
