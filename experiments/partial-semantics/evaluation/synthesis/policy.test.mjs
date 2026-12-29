import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidates } from './candidates.mjs';
import { createPolicy } from './policy.mjs';

const modes = candidates();
const prefix = 'Verify current facts with authorized tools. ';
const developer = { role: 'developer', content: prefix + 'Keep the full timestamp.' };
const user = { role: 'user', content: prefix + 'Check the current reading.' };

test('P omits only the leading developer sentence on the initial request', () => {
  const raw = { input: [developer, user] };
  const next = createPolicy(modes.P, {}, {});
  assert.deepEqual(next(raw, [], []).body.input, [{ ...developer, content: 'Keep the full timestamp.' }, user]);
  assert.deepEqual(next(raw, [], []).body, raw);
  for (const head of [user, { ...developer, content: 'App policy. ' + developer.content }]) {
    const body = { input: [head, user] };
    assert.deepEqual(createPolicy(modes.P, {}, {})(body, [], []).body, body);
  }
});

test('H and B5L offer their own schema only on an eligible declared table in a mixed catalog', () => {
  const table = {
    input: {},
    output: { items: [{ id: ['string', 'ID'] }, 'Rows'], complete: ['boolean', 'All pages'] },
  };
  const declared = { ...table, layout: { list: 'items', id: 'id', complete: 'complete' } };
  const defs = {
    active: declared,
    ordinary: table,
    blocked: { ...declared, blocked: true },
    custom: { ...declared, input: { _plan: ['string', 'App setting'] } },
  };
  const tools = Object.keys(defs).map(name => ({
    name,
    parameters: { properties: name === 'custom' ? { _plan: { type: 'string' } } : {} },
  }));
  for (const [key, required] of [
    ['H-M', 'operation'],
    ['B5L-M', 'render'],
  ]) {
    const raw = { input: [developer, user], tools: structuredClone(tools) };
    const { body, after } = createPolicy(modes[key], defs, {})(raw, [], []);
    assert.deepEqual(body.tools[0].parameters.properties._plan.required, [required]);
    assert.deepEqual(body.tools.slice(1), tools.slice(1));
    assert.deepEqual(raw.tools, tools);
    const reply = { output: [{ type: 'function_call', name: 'custom', arguments: '{"_plan":"family"}' }] };
    assert.deepEqual(after(reply), reply);
  }
});

const sample = { name: 'readGauge', args: { tag: 'K' }, value: { width: 4 }, decision: 'read' };
const output = { width: { description: 'Width in mm' }, unused: { description: 'Absent field' } };
const visible = {
  name: sample.name,
  description: 'Read gauge.\nOutput: ' + JSON.stringify({ anyOf: [{ properties: output }] }),
};
const defs = { readGauge: { output: { width: ['number', 'Internal label'] } } };
const call = { type: 'function_call', name: sample.name, call_id: 'now', arguments: JSON.stringify(sample.args) };
const slot = { type: 'function_call_output', call_id: 'now', output: JSON.stringify(sample.value) };
const input = [developer, user, { ...call, call_id: 'old' }, { ...slot, call_id: 'old' }, user, call, slot];

test('M restores only previously visible labels on the current receipt when definitions disappear', () => {
  for (const mode of ['M', 'F', 'R']) {
    const record = {};
    const next = createPolicy(modes[mode], defs, record);
    next({ input: [developer, user], tools: [visible] }, [], []);
    const stillVisible = { input, tools: [visible] };
    assert.deepEqual(next(stillVisible, [sample], []).body, stillVisible);
    const { body } = next({ input: structuredClone(input) }, [sample], []);
    const eligible = mode !== 'R';
    const expected = eligible ? { fields: { width: 'Width in mm' }, data: sample.value } : sample.value;
    assert.deepEqual(body.input.slice(0, -1), input.slice(0, -1));
    assert.deepEqual(JSON.parse(body.input.at(-1).output), expected);
    assert.deepEqual(record.shown, eligible ? ['label'] : []);
  }
});

test('unmatched evidence or another tool’s public definition cannot supplement a result', () => {
  for (const [def, receipt, result] of [
    [visible, { ...sample, args: { tag: 'L' } }, slot],
    [visible, { ...sample, value: { width: 8 } }, slot],
    [visible, { ...sample, decision: 'blocked' }, slot],
    [visible, sample, { ...slot, call_id: 'old' }],
    [{ ...visible, name: 'readOtherGauge' }, sample, slot],
  ]) {
    const next = createPolicy(modes.M, defs, {});
    next({ input: [developer, user], tools: [def] }, [], []);
    const raw = { input: [developer, user, call, result] };
    const expected = structuredClone(raw);
    assert.deepEqual(next(raw, [receipt], []).body, expected);
  }
});
