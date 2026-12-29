import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as contract from './contract.mjs';
import { create } from './hybrid.mjs';
import { decode, encode } from './protocol.mjs';
import { evaluatePlan } from './executor.mjs';
import { policy } from './decisions.mjs';
function replied(output) {
  return { output };
}
function message(text) {
  return { type: 'message', content: [{ text }] };
}
function proposal(name, args) {
  return { type: 'function_call', name, arguments: JSON.stringify(args), call_id: 'first' };
}
const pub = {
  id: ['string', 'SKU'],
  qty: ['number', 'Quantity'],
  available: ['boolean', 'Available'],
  length: ['number', 'Length in cm'],
  unit: ['string', 'Basis'],
};
const table = {
  input: { register: ['string', 'Register'] },
  output: { items: [pub, 'List'], complete: ['boolean', 'All pages included'] },
};
const product = { id: 'X', qty: 0, available: false, length: 120, unit: 'per' };
const data = {
  complete: true,
  items: [product, { ...product, id: 'Y', qty: 3 }, { ...product, id: 'Z', length: 500 }],
};
const base = { list: 'items', id: 'id', complete: 'complete', select: ['id'], render: 'list' };
function calc(plan, d = data) {
  return evaluatePlan({ ...base, ...plan }, table, d);
}
test('filter, exact comparisons, inclusion, or and ties', () => {
  assert.equal(
    calc({
      where: [
        ['available', 'eq', false],
        ['qty', 'eq', 0],
        ['length', 'gte', 120],
      ],
      sort: ['length', 'desc'],
      take: 2,
    }).text,
    'Z,X',
  );
  assert.equal(
    calc({
      where: [
        ['length', '!lte', 120],
        ['id', 'in', ['Y']],
      ],
      logic: 'or',
    }).text,
    'Y,Z',
  );
  assert.equal(calc({ where: [['id', '!contains', 'X']], sort: ['length', 'asc'] }).text, 'Y,Z');
  assert.equal(calc({ where: [['length', 'lt', 120]] }).text, 'NONE');
});
test('missing, partial, empty, failed and bad types are distinct', () => {
  for (const v of [null, undefined, false, 0, '120']) {
    const r = calc({ where: [['length', 'lt', 120]] }, { complete: true, items: [{ ...product, length: v }] });
    assert.equal(r.state, v === 0 ? 'ok' : 'evidence');
  }
  for (const d of [
    { complete: false, items: [] },
    { unavailable: true },
    { complete: 1, items: [] },
    { complete: true, items: [null] },
  ])
    assert.equal(calc({}, d).state, 'evidence');
  assert.equal(calc({}, { complete: true, items: [] }).text, 'NONE');
  assert.equal(calc({ where: [['length', 'gt', '1']] }).state, 'schema');
  assert.equal(calc({ select: ['__proto__'] }).state, 'schema');
  assert.equal(calc({ select: ['secret'] }, { complete: true, items: [{ ...product, secret: 1 }] }).state, 'schema');
  assert.equal(calc({ order: 'secret' }).state, 'syntax');
  assert.equal(calc({ where: [['qty', 'toString', 1]] }).state, 'syntax');
  assert.equal(calc({ take: -1, sort: ['qty', 'asc'] }).state, 'syntax');
});
test('exact aggregates, bases, conversions and bounded input', () => {
  for (const [op, want] of [
    ['min', 0],
    ['avg', 1],
    ['sum', 3],
    ['max', 3],
  ])
    assert.equal(calc({ aggregate: [op, 'qty'], render: 'scalar' }).text, String(want));
  assert.equal(calc({ select: ['length'], convert: ['length', 'cm', 'mm'] }).text, '1200,1200,5000');
  assert.equal(calc({ select: ['length'], convert: ['length', 'm', 'cm'] }).state, 'schema');
  assert.equal(calc({ basis: ['unit', 'total'] }).state, 'evidence');
  assert.equal(calc({ aggregate: ['count'], render: 'scalar' }, { complete: true, items: [] }).text, '0');
  assert.equal(
    calc(
      { aggregate: ['sum', 'qty'], render: 'scalar' },
      {
        complete: true,
        items: [
          { ...product, qty: Number.MAX_SAFE_INTEGER },
          { ...product, id: 'Y', qty: 1 },
        ],
      },
    ).state,
    'evidence',
  );
  assert.equal(calc({ distinct: true }, { complete: true, items: [product, product] }).text, 'X');
  assert.equal(
    calc({ distinct: true }, { complete: true, items: [product, { ...product, qty: 1 }] }).state,
    'evidence',
  );
  const items = Array.from({ length: 1000 }, (_, i) => ({ ...product, id: 'P' + i }));
  assert.equal(calc({ aggregate: ['count'], render: 'scalar' }, { complete: true, items }).text, '1000');
  assert.equal(calc({}, { complete: true, items: [...items, product] }).state, 'evidence');
});
test('Do not let private plans alter the dispatched arguments', () => {
  const defs = { inventory: table };
  const actual = { register: 'M3' };
  const raw = { tools: [{ name: 'inventory', parameters: { properties: { register: { type: 'string' } } } }] };
  const copy = structuredClone(raw);
  for (const variant of ['B1', 'B4', 'B5']) {
    const e = encode(raw, variant, defs);
    assert(e.tools[0].parameters.properties._plan);
    assert.deepEqual(raw, copy);
    const p = variant === 'B4' ? { l: 'items', c: 'complete', i: 'id', p: ['id'], r: 'list' } : base;
    const z = decode(replied([proposal('inventory', { ...actual, _plan: p })]), variant, defs);
    assert.deepEqual(z.proposal.plan, base);
    assert.deepEqual(JSON.parse(z.data.output[0].arguments), actual);
  }
  const named = { ...defs, planResult: table };
  assert.deepEqual(encode(raw, 'B2', named), raw);
  const appResponse = replied([proposal('inventory', { ...actual, _plan: base })]);
  const unmodified = decode(appResponse, 'B2', named);
  assert.deepEqual(unmodified.data, appResponse);
  assert.equal(unmodified.proposal, undefined);
  const good = proposal('inventory', actual);
  const internal = proposal('planResult', { source: 'inventory', plan: base });
  assert.equal(decode(replied([internal]), 'B2', defs).retry, true);
  for (const actions of [
    [good, good, internal],
    [good, internal, internal],
    [good, proposal('planResult', { source: 'bogus', plan: base })],
  ]) {
    const x = decode(replied(actions), 'B2', defs);
    assert(!x.proposal);
    assert(x.data.output.every(o => o.name === 'inventory'));
  }
  const z = decode(replied([message('malformed')]), 'B3', defs);
  assert.equal(z.retry, true);
});
test('real parser can flag a contradictory bound, leave a different unit and field alone', () => {
  const c = create('C4', 'Show length at least 120 cm.'),
    r = {};
  c.start({}, null, r);
  const rule = (k, op, v) => c.reject({ ...base, where: [[k, op, v]] }, table, r);
  assert.equal(rule('length', 'gt', 120), true);
  assert.equal(rule('length', 'gte', 120), false);
  assert.equal(rule('qty', 'lt', 120), false);
  assert.equal(
    c.reject(
      { ...base, where: [['length', 'gt', 120]] },
      { ...table, output: { items: [{ ...pub, length: ['number', 'Length in mm'] }, 'List'] } },
      r,
    ),
    false,
  );
});
test('explicit single read still needs the authorized named tool and typed input', () => {
  const c = create('C5', 'Check loadChart. Capacity: 20 kg.'),
    raw = { input: [{ role: 'user' }], tools: [{ name: 'loadChart' }] };
  const d = { description: 'Load chart', input: { capacity: ['number', 'Capacity in kg'] } };
  assert.deepEqual(c.start(raw, { loadChart: d }, {}), {
    local: 'read',
    calls: [{ name: 'loadChart', args: { capacity: 20 } }],
  });
  assert.equal(c.start(raw, { loadChart: { ...d, blocked: true } }, {}), undefined);
  assert.equal(c.start(raw, { loadChart: { ...d, input: { x: ['string', 'Name'] } } }, {}), undefined);
});

test('Use one plan only with its original call and receipt, never forward it to the service', () => {
  const layout = { list: 'items', id: 'id', complete: 'complete' };
  const defs = {
    inventory: { ...table, layout },
    lastUpdate: { input: {}, output: { date: ['string', 'Last update'] } },
  };
  const raw = {
    input: [{ role: 'user', content: 'Return the ID with the largest quantity.' }],
    tools: [
      { name: 'inventory', parameters: { properties: { register: { type: 'string' } } } },
      { name: 'lastUpdate', parameters: { properties: {} } },
    ],
  };
  const args = { register: 'M3' };
  const plan = { select: ['id'], render: 'list', sort: ['qty', 'desc'], take: 1 };
  const compact = { operation: 'list', field: 'id', by: 'qty', direction: 'desc', take: 1 };
  for (const [variant, execution, _plan] of [
    ...['E0', 'E1', 'E2', 'E3', 'E4'].map(e => ['B1', e, { ...layout, ...plan }]),
    ['H', 'E0', compact],
    ['H', 'E3', compact],
    ['B5L', 'E3', plan],
  ]) {
    const trace = { proposals: [] };
    const decide = policy({ variant, execution }, defs, trace);
    const first = decide(raw, [], []);
    const [inventory, other] = first.body.tools;
    if (variant !== 'B1') assert.deepEqual(other, raw.tools[1]);
    if (variant === 'H') assert.deepEqual(inventory.parameters.properties._plan.required, ['operation']);
    const request = first.after(replied([proposal('inventory', { ...args, _plan })]));
    const [call] = request.output;
    assert.deepEqual(JSON.parse(call.arguments), args);
    trace.proposals.push({ name: call.name, args });
    const second = {
      ...raw,
      input: [
        ...raw.input,
        call,
        { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(data) },
      ],
    };
    const receipt = { name: call.name, args, decision: 'read', value: data };
    const result = decide(second, [receipt], []);
    if (execution === 'E0') assert.deepEqual(result.body, second);
    if (execution === 'E1' || execution === 'E2') {
      const view = JSON.parse(result.body.input.at(-1).output);
      assert.deepEqual(view.computed.items, [{ id: 'Y' }]);
      if (execution === 'E1') assert.deepEqual(view.observation, data);
      else assert.deepEqual(view.evidence, [{ id: 'Y', qty: 3 }]);
    }
    if (execution === 'E3' || execution === 'E4') assert.deepEqual(result, { local: 'answer', text: 'Y' });
    assert.deepEqual(decide(second, [receipt], []), { body: second });
    assert.deepEqual(JSON.parse(second.input.at(-1).output), data);
  }
});
test('A changed or unavailable receipt cannot support the planned reply', () => {
  const args = { register: 'M3' },
    call = proposal('inventory', args);
  const raw = { input: [{ role: 'user', content: 'Get all IDs.' }] };
  const next = {
    input: [...raw.input, call, { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(data) }],
  };
  const matching = { name: 'inventory', decision: 'read', args, value: data };
  for (const change of [
    { decision: 'blocked' },
    { name: 'other' },
    { args: { register: 'M4' } },
    { value: { complete: true, items: [] } },
  ]) {
    const decide = policy(
      { variant: 'B6', oracle: { source: 'inventory', plan: base } },
      { inventory: table },
      { proposals: [{ args }] },
    );
    decide(raw, [], []);
    assert.deepEqual(decide(next, [{ ...matching, ...change }], []), { body: next });
  }
});

test('A host layout supplies absent roles without changing the original call or overwriting conflicts', () => {
  const layout = { list: 'items', id: 'id', complete: 'complete' };
  const defs = { inventory: { ...table, layout } };
  const raw = { tools: [{ name: 'inventory', parameters: { properties: {} } }] };
  assert.deepEqual(contract.encode(raw, 'B5L', defs), encode(raw, 'B5', defs));
  const args = { register: 'M3' };
  function parse(variant, plan) {
    const response = replied([proposal('inventory', { ...args, _plan: plan })]);
    const result = contract.decode(response, variant, defs);
    assert.deepEqual(JSON.parse(result.data.output[0].arguments), args);
    return result.proposal.plan;
  }
  const list = { select: ['id'], render: 'list' };
  assert.deepEqual(parse('B5L', list), base);
  for (const k of Object.keys(layout)) assert.equal(parse('B5L', { ...base, [k]: 'qty' }), null);
  const query = { operation: 'list', field: 'id', by: 'qty', direction: 'desc', take: 1 };
  const plan = parse('H', query);
  assert.equal(evaluatePlan(plan, defs.inventory, data).text, 'Y');
  assert.equal(evaluatePlan(plan, defs.inventory, { ...data, complete: false }).state, 'evidence');
  assert.equal(evaluatePlan(parse('H', { operation: 'count' }), defs.inventory, data).text, '3');
  for (const invalid of [
    { ...query, id: 'qty' },
    { operation: 'sum' },
    { operation: 'count', field: 'qty' },
    { operation: 'count', by: 'id' },
  ])
    assert.equal(parse('H', invalid), null);
  const app = { inventory: { ...defs.inventory, input: { _plan: ['string', 'Application data'] } } };
  const call = replied([proposal('inventory', { _plan: 'customer choice' })]);
  for (const variant of ['B5L', 'H']) {
    assert.deepEqual(contract.encode(raw, variant, app), raw);
    assert.deepEqual(contract.decode(call, variant, app).data, call);
  }
});
