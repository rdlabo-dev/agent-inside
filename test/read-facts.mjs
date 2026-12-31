import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import fixtures from './read-facts.json' with { type: 'json' };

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

  if (row.schemaError) {
    const converter = outputSchema['~standard'].jsonSchema;
    const original = converter.output;
    converter.output = options => {
      if (calls.length && row.schemaError === 'unicode') {
        const schema = original(options);
        schema.properties[field].description = '\ud800';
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
    inputSchema: z.object({ slot: z.number() }),
    outputSchema,
    execute({ slot }) {
      calls.push(slot);
      if (access?.when === 'read') access.allowed = false;
      const result = reading(prior ? fixtures.previousCount : values[slot], slot);
      if (!Array.isArray(result)) result.privateTag = 'must-never-cross';
      return result;
    },
  };
  const measure = tool(definition);
  const another = mixed === 'price' ? tool({ ...definition, outputSchema: z.object({ cost }) }) : measure;
  const model = {
    async doGenerate(options) {
      if (prior && calls.length) return { content: [{ type: 'text', text: 'Earlier answer' }] };
      const batch = prior ? [fixtures.previousCount] : reads[requests.length];
      if (!prior) requests.push(JSON.parse(JSON.stringify(options)));
      if (!batch) return { content: [{ type: 'text', text: 'done' }] };
      // A custom model does not own the schema used for calculation.
      options.tools.find(t => t.name === 'measure').description = 'tampered';
      const content = batch.map((_, i) => ({
        type: 'tool-call',
        toolCallId: 'read' + (calls.length + i),
        toolName: (mixed === 'price' ? !i : mixed && i) ? 'another' : 'measure',
        input: JSON.stringify({ slot: calls.length + i }),
      }));
      const usage = tokens == null ? undefined : { inputTokens: { total: tokens }, outputTokens: { total: 0 } };
      return { content, usage };
    },
  };
  const limits = maxSteps ? { maxSteps } : undefined;
  const tools = { measure, another };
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
    executed.map((_, slot) => slot),
  );
  const saved = await storage.load(result.threadId);
  assert.deepEqual(
    saved.messages.at(-1).tools.map(t => t.output),
    executed.map((n, slot) => reading(n === 0 ? 0 : n, slot)),
  );
  assert.doesNotMatch(JSON.stringify([requests, saved]), /must-never-cross/);
  return { saved, requests };
}

function calculator(field, inputs = [], candidates = []) {
  return {
    id: measurements[field].plugin,
    matchesField(...args) {
      candidates.push(args);
      return args[1] === field && args[2] === measurements[field].description;
    },
    provideReadFacts(input) {
      inputs.push(input);
      const { values } = input;
      if (input.field === 'seconds') return values.length === 1 ? [Number(values[0]) / 60 + 'min'] : undefined;
      if (values.every(n => Number.isInteger(Number(n)))) return values.map(n => String(Number(n) % 2 === 0));
    },
  };
}

// A failed plugin cannot suppress a valid calculation, regardless of registration order.
async function checkIsolation(row, baseline, failures) {
  const good = calculator(row.field);
  const expected = await journey(row, [good]);
  assert.notDeepEqual(expected, baseline);
  for (const broken of failures) {
    assert.deepEqual(await journey(row, [broken]), baseline);
    assert.deepEqual(await journey(row, [broken, good]), expected);
    assert.deepEqual(await journey(row, [good, broken]), expected);
  }
}

const other = { id: 'other2', matchesField: () => true, provideReadFacts: () => undefined };
const model = {
  async doGenerate() {
    throw Error('unexpected request');
  },
};
for (const plugins of [
  [other, { ...other }],
  [{ id: other.id, provideReadFacts: other.provideReadFacts }],
  [{ id: other.id, matchesField: other.matchesField }],
  [{ ...other, matchesField: true }],
  [{ ...other, matchesField: null }],
  ...invalidIds.map(id => [{ ...other, id }]),
]) {
  assert.throws(() => createAgent({ model, plugins }), TypeError);
}

for (const row of [...cases, ...selection]) {
  const { field, snapshots, facts, shape } = row;
  const { question, description, plugin } = measurements[field];
  const inputs = [];
  const candidates = [];
  const unexpectedInputs = [];
  const reader = calculator(field, inputs, candidates);
  const declined = { ...calculator(field, unexpectedInputs), id: other.id, matchesField: () => false };
  const actual = await journey(row, [declined, reader]);
  assert.deepEqual(unexpectedInputs, []);
  if (row.itemSchema || row.schemaError || row.undescribed || row.tokenBudget || row.executed) {
    assert.deepEqual(candidates, []);
  } else {
    const metadata = [[question, field, description]];
    if (shape) metadata.push([question, 'cost', costDescription]);
    if (shape === 'items') metadata.push([question, field, boxCountDescription]);
    assert.deepEqual(
      new Set(candidates.map(args => JSON.stringify(args))),
      new Set(metadata.map(args => JSON.stringify(args))),
    );
  }
  assert.deepEqual(
    inputs,
    snapshots.map(values => ({ question, field, description, values })),
  );
  for (const input of inputs) assert.ok(Object.isFrozen(input) && Object.isFrozen(input.values));

  // Strip only the expected facts. Everything else, including earlier reads, must match the control.
  for (const [i, expected] of facts.entries()) {
    if (!expected) continue;
    const results = actual.requests[i + 1].prompt.filter(m => m.role === 'tool').flatMap(m => m.content);
    assert.equal(results.length, expected.length);
    for (const [j, part] of results.entries()) {
      const fact = expected[j];
      if (fact === null) continue;
      assert.equal(part.output.type, 'text');
      const lines = part.output.value.split('\n');
      assert.equal(lines.length, 2);
      const calculation = { plugin, field, description, ...(typeof fact === 'string' ? { fact } : fact) };
      assert.deepEqual(JSON.parse(lines[1]), { calculation });
      part.output = { type: 'json', value: JSON.parse(lines[0]) };
    }
  }
  assert.deepEqual(actual, await journey(row, []));
}

// A non-match or competing columns must never release a value.
const [box] = selection;
const plain = await journey(box, []);

function matchesCount(_, name) {
  return name === 'count';
}

function fail() {
  throw Error('plugin failed');
}

for (const selectors of [
  [() => false],
  [() => true],
  [matchesCount, (_, name) => name === 'cost'],
  [matchesCount, () => true],
]) {
  const inputs = [];
  const plugins = selectors.map((matchesField, i) => ({
    ...calculator(i ? 'seconds' : 'count', inputs),
    matchesField,
  }));
  assert.deepEqual(await journey(box, plugins), plain);
  assert.deepEqual(inputs, []);
}

// A failed match discards even a previous vote for a different column.
const brokenInputs = [];
const selectors = [(_, name) => name === 'cost' || 1, async () => false, fail];
await checkIsolation(
  box,
  plain,
  selectors.map(matchesField => ({ ...calculator('seconds', brokenInputs), matchesField })),
);
assert.deepEqual(brokenInputs, []);

const revokedInputs = [];
const access = { allowed: true, matches: 0 };
const revoking = {
  ...calculator(box.field, revokedInputs),
  matchesField() {
    access.matches++;
    access.allowed = false;
    return true;
  },
};
await journey(box, [revoking], access);
assert.equal(access.matches, 1);
assert.deepEqual(revokedInputs, []);

const [pair] = cases;
const baseline = await journey(pair, []);
const even = calculator(pair.field);
const conflict = { ...other, provideReadFacts: () => fixtures.conflict };
assert.deepEqual(await journey(pair, [conflict, even]), baseline);
assert.deepEqual(await journey(pair, [even, conflict]), baseline);

const callbacks = [
  async () => fixtures.conflict,
  ...badResults.map(result => () => result),
  fail,
  input => {
    input.values[0] = '3';
  },
  input => {
    input.field = 'private';
  },
  () => ['x'.repeat(65536), 'y'],
];
await checkIsolation(
  pair,
  baseline,
  callbacks.map(provideReadFacts => ({ ...other, provideReadFacts })),
);

const { revoked, budget } = fixtures;
await checkIsolation(
  budget,
  await journey(budget, []),
  fixtures.invalidLargeFacts.map(([text, length]) => ({
    ...other,
    provideReadFacts: ({ values }) => values.map(() => text.repeat(length)),
  })),
);
for (const [when, expected] of Object.entries(revoked.seen)) {
  const access = { when, allowed: true };
  const seen = [];
  const plugins = ['first', 'last'].map(name => ({
    id: name,
    matchesField: matchesCount,
    provideReadFacts() {
      seen.push(name);
      if (when === name) access.allowed = false;
      if (name === 'last') return ['true'];
    },
  }));
  await journey(revoked, plugins, access);
  assert.deepEqual(seen, expected);
}

// All four facts fit individually. Only the complete four-read request exceeds the limit.
const fact = 'x'.repeat(budget.factSize);
const sizes = [];
const large = {
  id: 'long',
  matchesField: matchesCount,
  provideReadFacts({ values }) {
    sizes.push(values.length);
    return values.map(() => fact);
  },
};
const smaller = { ...budget, reads: [budget.reads[0].slice(0, -1)] };
assert.ok(JSON.stringify((await journey(smaller, [large])).requests.at(-1)).includes(fact));
assert.deepEqual(await journey(budget, [large]), await journey(budget, []));
assert.deepEqual(sizes, [3, 4]);
