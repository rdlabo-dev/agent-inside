import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import fixtures from './read-facts.json' with { type: 'json' };

const { threadId, measurements, cases, invalidIds, badResults } = fixtures;

// Each batch of reads is proposed on a separate model request.
async function journey(row, plugins, access) {
  const { field, reads, mixed, maxSteps, undescribed, resumed, tokens, tokenBudget } = row;
  const { question, description } = measurements[field];
  const values = reads.flat();
  const calls = [];
  const requests = [];
  const output = values.includes(null) ? z.number().nullable() : z.number();
  const outputSchema = z.object({ [field]: undescribed ? output : output.describe(description) });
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
  const measure = tool({
    description: 'Read a measurement',
    enabled: () => access?.allowed ?? true,
    inputSchema: z.object({ slot: z.number() }),
    outputSchema,
    execute({ slot }) {
      calls.push(slot);
      if (access?.when === 'read') access.allowed = false;
      return { [field]: values[slot], privateTag: 'must-never-cross' };
    },
  });
  let prior = resumed;
  const model = {
    async doGenerate(options) {
      if (prior) return { content: [{ type: 'text', text: 'Earlier answer' }] };
      const batch = reads[requests.length];
      requests.push(JSON.parse(JSON.stringify(options)));
      if (!batch) return { content: [{ type: 'text', text: 'done' }] };
      // A custom model does not own the schema used for calculation.
      options.tools.find(t => t.name === 'measure').description = 'tampered';
      const content = batch.map((_, i) => ({
        type: 'tool-call',
        toolCallId: 'read' + (calls.length + i),
        toolName: mixed && i ? 'another' : 'measure',
        input: JSON.stringify({ slot: calls.length + i }),
      }));
      const usage = tokens == null ? undefined : { inputTokens: { total: tokens }, outputTokens: { total: 0 } };
      return { content, usage };
    },
  };
  const limits = maxSteps ? { maxSteps } : undefined;
  const agent = createAgent({ model, tools: { measure, another: measure }, plugins, limits });
  const storage = memoryStorage();
  if (prior) await agent.run('Earlier question', { storage, newThreadId: threadId });
  prior = false;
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
    executed.map(n => ({ [field]: n === 0 ? 0 : n })),
  );
  assert.doesNotMatch(JSON.stringify([requests, saved]), /must-never-cross/);
  return { saved, requests };
}

function calculator(field, inputs = []) {
  return {
    id: measurements[field].plugin,
    provideReadFacts(input) {
      inputs.push(input);
      const { values } = input;
      if (input.field === 'seconds') return values.length === 1 ? [Number(values[0]) / 60 + 'min'] : undefined;
      if (values.every(n => Number.isInteger(Number(n)))) return values.map(n => String(Number(n) % 2 === 0));
    },
  };
}

const other = { id: 'other@1', provideReadFacts: () => undefined };
const model = {
  async doGenerate() {
    throw Error('unexpected request');
  },
};
for (const plugins of [[other, { ...other }], [{ id: other.id }], ...invalidIds.map(id => [{ ...other, id }])]) {
  assert.throws(() => createAgent({ model, plugins }), TypeError);
}

for (const row of cases) {
  const { field, snapshots, facts } = row;
  const { question, description, plugin } = measurements[field];
  const inputs = [];
  const actual = await journey(row, [other, calculator(field, inputs)]);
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
      assert.equal(part.output.type, 'text');
      const lines = part.output.value.split('\n');
      assert.equal(lines.length, 2);
      assert.deepEqual(JSON.parse(lines[1]), { calculation: { plugin, field, fact: expected[j] } });
      part.output = { type: 'json', value: JSON.parse(lines[0]) };
    }
  }
  assert.deepEqual(actual, await journey(row, []));
}

const [pair] = cases;
const baseline = await journey(pair, []);
const even = calculator(pair.field);
const conflict = { ...other, provideReadFacts: () => fixtures.conflict };
assert.deepEqual(await journey(pair, [conflict, even]), baseline);
assert.deepEqual(await journey(pair, [even, conflict]), baseline);

for (const provideReadFacts of [
  async () => fixtures.conflict,
  ...badResults.map(result => () => result),
  () => {
    throw Error('failed calculation');
  },
  input => {
    input.values[0] = '3';
  },
  input => {
    input.field = 'private';
  },
  () => ['x'.repeat(65536), 'y'],
]) {
  const rival = { ...other, provideReadFacts };
  for (const plugins of [[rival], [even, rival], [rival, even]])
    assert.deepEqual(await journey(pair, plugins), baseline);
}

const { revoked, budget } = fixtures;
for (const [when, expected] of Object.entries(revoked.seen)) {
  const access = { when, allowed: true };
  const seen = [];
  const plugins = ['first', 'last'].map(name => ({
    id: name + '@1',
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
  id: 'long@1',
  provideReadFacts({ values }) {
    sizes.push(values.length);
    return values.map(() => fact);
  },
};
const smaller = { ...budget, reads: [budget.reads[0].slice(0, -1)] };
assert.ok(JSON.stringify((await journey(smaller, [large])).requests.at(-1)).includes(fact));
assert.deepEqual(await journey(budget, [large]), await journey(budget, []));
assert.deepEqual(sizes, [3, 4]);
