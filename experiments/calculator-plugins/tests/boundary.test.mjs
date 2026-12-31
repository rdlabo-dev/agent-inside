import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '@agent-inside/plugins';
import { attach, forTurn } from './turn.mjs';

const ids = ['zero-probe@1'];
const calculate = install(ids);

function size(value) {
  return Buffer.byteLength(JSON.stringify(value));
}

function batch() {
  const name = 'readBalance';
  const definition = {
    type: 'object',
    properties: { grams: { type: 'number', description: 'Balance (g)', extra: [true] } },
  };
  const tool = { name, description: 'Read the balance.\nOutput: ' + JSON.stringify(definition) };
  const prompt = [
    { role: 'system', content: 'setup' },
    { role: 'user', content: [{ type: 'text', text: 'Is Balance (g) zero?' }] },
  ];
  const executions = [];
  for (const [slot, grams] of [120, 1200].entries()) {
    const ref = { toolName: name, toolCallId: 'read' + slot };
    const input = { slot };
    prompt.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: { grams } } }] },
    );
    executions.push({ name, args: { slot }, offered: structuredClone(tool) });
  }
  return [{ prompt, tools: [tool] }, executions];
}

test('definitions and arguments respect JSON types', () => {
  const [req, exec] = batch();
  assert.notEqual(attach(req, exec, calculate), req);
  const read = version => ({
    name: 'balance',
    properties: {
      grams: { type: 'number', description: 'Balance (g)', extra: [version] },
    },
    value: { grams: 1200 },
  });
  for (const [a, b] of [
    [true, 1],
    [false, 0],
  ]) {
    assert.equal(calculate({ question: 'Is Balance (g) zero?', reads: [read(a), read(b)] }), undefined);
  }
  const changed = structuredClone(req);
  changed.tools[0].description = changed.tools[0].description.replace('[true]', '[1]');
  assert.equal(attach(changed, exec, calculate), changed);
  req.prompt[2].content[0].input.slot = false;
  assert.equal(attach(req, exec, calculate), req);
});

test('a new request starts from unmodified input, stale and partial reads are ignored', () => {
  const [req, exec] = batch();
  const original = structuredClone(req);
  const first = attach(req, exec, calculate);
  assert.deepEqual(attach(req, exec, calculate), first);
  assert.deepEqual(req, original);
  assert.equal(attach(first, exec, calculate), first);
  assert.equal(attach(req, exec.slice(1), calculate), req);
  assert.equal(
    attach(req, exec, () => {
      throw Error('failed');
    }),
    req,
  );
  for (const mutate of [
    r => r.tools.pop(),
    r => (r.prompt[3].content[0].toolCallId = 'previous0'),
    r => (r.prompt[2].content[0].toolName = 'other'),
    r => r.prompt[1].content.push({ type: 'file' }),
    r => r.prompt.splice(1, 0, { role: 'user', content: [{ type: 'text', text: 'earlier' }] }),
  ]) {
    const changed = structuredClone(req);
    mutate(changed);
    assert.equal(attach(changed, exec, calculate), changed);
  }
});

test('all additions fit together or none are used', () => {
  for (const limit of [65535, 65536, 65537]) {
    const [req, exec] = batch();
    const current = size(attach(req, exec, calculate));
    req.prompt[0].content += ' '.repeat(limit - current);
    const rendered = attach(req, exec, calculate);
    if (limit > 65536) assert.equal(rendered, req);
    else assert.equal(size(rendered), limit);
  }
});

test('only an actual empty list means off', () => {
  const model = {};
  assert.equal(forTurn(model, []), model);
  for (const invalid of [null, false, 0, {}, '']) assert.throws(() => forTurn(model, invalid), TypeError);
});

function input(question, field, description, tokens) {
  const properties = { [field]: { type: 'number', description } };
  const reads = tokens.map(t => ({ name: 'measure', properties, value: { [field]: JSON.parse(t) } }));
  return { question, reads };
}

test('only the same single disclosed numeric key can be used', () => {
  const batch = input('Is Balance (g) zero?', 't', 'Balance (g)', ['45']);
  assert.equal(calculate(batch).length, 1);
  const [read] = batch.reads;
  for (const patch of [
    { properties: { ...read.properties, optional: { type: 'number' } } },
    { value: { t: 45, other: 0 } },
    { value: { other: 45 } },
    { value: { t: '45' } },
    { value: { t: true } },
    { value: { t: Infinity } },
    { properties: { t: { description: 'Balance (g)', type: 'string' } } },
    { properties: {} },
    { properties: null },
  ])
    assert.equal(calculate({ ...batch, reads: [{ ...read, ...patch }] }), undefined);
});

test('do not combine different readers or different definitions', () => {
  const batch = input('Is Balance (g) zero?', 'grams', 'Balance (g)', ['120', '1200']);
  for (const patch of [
    { name: 'anotherTool' },
    { properties: { grams: { type: 'number', description: 'Mass (kg)' } } },
    { properties: { grams: { type: 'integer', description: 'Balance (g)' } } },
  ])
    assert.equal(calculate({ ...batch, reads: [batch.reads[0], { ...batch.reads[1], ...patch }] }), undefined);
});
