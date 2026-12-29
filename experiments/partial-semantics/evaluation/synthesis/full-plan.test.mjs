import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode } from '../planning/prototype/contract.mjs';
import { fullPlan, proposedPlans } from './full-plan.mjs';

const layout = { list: 'parts', id: 'code', complete: 'allPages' };
const parts = {
  layout,
  input: {},
  output: { parts: [{ code: ['string', 'Key'] }, 'Parts'], allPages: ['boolean', 'All pages'] },
};
const defs = { listParts: parts };
const count = { aggregate: ['count'], render: 'scalar' };

function call(plan, name = 'listParts') {
  return { type: 'function_call', name, arguments: JSON.stringify({ _plan: plan }) };
}

test('count layout omissions once per proposal, before decoding fills names and strips _plan', () => {
  const raw = { output: [call(count)] };
  const copy = structuredClone(raw);
  assert.deepEqual(fullPlan(defs, raw), { declared: 1, filled: 1, conflicts: 0 });
  assert.deepEqual(raw, copy);
  const decoded = decode(raw, 'B5L', defs);
  assert.deepEqual(decoded.proposal.plan, { ...count, ...layout });
  assert.equal(fullPlan(defs, decoded.data).declared, 0);
});

test('count separate calls, with conflicts taking precedence over missing keys', () => {
  const conflict = call({ ...count, id: 'other', list: 'Parts' });
  const output = [call({ ...count, ...layout }), call({ ...count, list: 'parts', id: 'code' }), conflict];
  assert.deepEqual(fullPlan(defs, { output }), { declared: 3, filled: 1, conflicts: 1 });
  assert.equal(decode({ output: [conflict] }, 'B5L', defs).proposal.plan, null);
});

test('observe layout omissions even when the render instruction is invalid', () => {
  const output = [{}, { operation: 'count' }, { render: 'unknown' }, { render: null }].map(plan => call(plan));
  assert.deepEqual(fullPlan(defs, { output }), { declared: 4, filled: 4, conflicts: 0 });
});

test('ignore undeclared tools, blocked reads, scalar outputs, app-owned _plan and malformed calls', () => {
  const catalog = {
    ...defs,
    plain: { input: {}, output: parts.output },
    blocked: { ...parts, blocked: true },
    scalar: { ...parts, output: { size: ['number', 'Size'] } },
    custom: { ...parts, input: { _plan: ['string', 'App input'] } },
    noInput: { layout, output: parts.output },
    noOutput: { layout, input: {} },
  };
  const output = [
    ...['plain', 'blocked', 'scalar', 'custom', 'noInput', 'noOutput', 'missing', 'constructor'].map(name =>
      call(count, name),
    ),
    ...[null, [], 'text', false, undefined].map(value => call(value)),
    ...['{', 'null', '[]', { _plan: count }].map(args => ({ ...call(count), arguments: args })),
    { ...call(count), type: 'message' },
    null,
  ];
  assert.deepEqual([...proposedPlans(catalog, { output })], []);
  assert.deepEqual(fullPlan(catalog, { output: {} }), { declared: 0, filled: 0, conflicts: 0 });
});
