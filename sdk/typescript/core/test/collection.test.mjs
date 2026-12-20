import { adapterFor } from '../dist/tools/adapter.js';
import { pagedInput } from '../dist/tools/result-page.js';
import { hasUndeclaredFields, toolSchema } from '../dist/tools/schema.js';
import { defineTerminalTool } from '../dist/tools/terminal.js';
import { bindOperation } from '../dist/tools/define.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { tool } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';

test('invalid field hints use the published schema without rerunning its converter', async () => {
  let conversions = 0;
  const schema = {
    '~standard': {
      version: 1,
      vendor: 'example',
      jsonSchema: {
        input() {
          conversions++;
          const key = conversions === 1 ? 'guests' : 'internal';
          return { type: 'object', properties: { [key]: { type: 'integer' } } };
        },
      },
      validate: () => ({ issues: [{ path: ['guests'] }, { path: ['internal'] }] }),
    },
  };
  const paged = pagedInput(schema);
  const quote = defineTerminalTool('quote', 'Quote', paged, assert.fail, 'model');
  assert.deepEqual(quote.parameters, toolSchema(paged, 'input').parameters);
  let hints;
  assert.equal(await quote.validate({ name: 'quote', args: {} }, fields => (hints = fields)), false);
  assert.deepEqual(hints, ['guests']);
  assert.equal(conversions, 1);
});

test('every matching property schema checks nested targets', () => {
  const schema = {
    properties: { 'x-id': {} },
    patternProperties: { '^x-': {}, id$: { items: { properties: { guests: {} }, additionalProperties: false } } },
    additionalProperties: false,
  };
  assert.equal(hasUndeclaredFields(schema, { 'x-id': [{ guests: 3 }], 'x-note': 'ok' }), false);
  assert.equal(hasUndeclaredFields(schema, { 'x-id': [{ guests: 3, booking: 'B' }] }), true);
  assert.equal(hasUndeclaredFields(schema, { booking: 'B' }), true);
});

test('closed model inputs reject extra keys before transforms and open inputs preserve them', async () => {
  const call = { name: 'quote', args: { guests: 3, booking: 'K8' } };
  const shape = { guests: z.int() };
  const closed = defineTerminalTool('quote', 'Quote', z.object(shape).transform(assert.fail), assert.fail);
  assert.equal(await closed.validate(call), false);
  for (const schema of [z.looseObject(shape), z.object(shape).catchall(z.string())]) {
    const open = defineTerminalTool('quote', 'Quote', schema, input => input);
    const proposed = structuredClone(call);
    assert.equal(await open.validate(proposed), true);
    assert.deepEqual(await open.execute(proposed, {}), call.args);
  }
});

test('nested model inputs respect closed and open objects inside arrays', async () => {
  const args = { changes: [{ guests: 2 }, { guests: 3, booking: 'K8' }] };
  const shape = { guests: z.int() };
  const schema = item => z.object({ changes: z.array(item.nullable()) });
  const closed = defineTerminalTool('quote', 'Quote', schema(z.object(shape)).transform(assert.fail), assert.fail);
  assert.equal(await closed.validate({ name: 'quote', args }), false);
  for (const item of [z.looseObject(shape), z.object(shape).catchall(z.string())]) {
    const open = defineTerminalTool('quote', 'Quote', schema(item), input => input);
    const call = { name: 'quote', args: structuredClone(args) };
    assert.equal(await open.validate(call), true);
    assert.deepEqual(await open.execute(call, {}), args);
  }
});

test('recursive and tagged model inputs reject extra keys on the selected branch', async () => {
  const node = z.object({
    guests: z.int(),
    get child() {
      return node.optional();
    },
  });
  const schema = z.object({
    node,
    change: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('selected') }),
      z.object({ kind: z.literal('other'), booking: z.string() }),
    ]),
  });
  const quote = defineTerminalTool('quote', 'Quote', schema, input => input);
  const call = {
    name: 'quote',
    args: { node: { guests: 2, child: { guests: 3 } }, change: { kind: 'selected' } },
  };
  assert.equal(await quote.validate(call), true);
  call.args.change.booking = 'K8';
  assert.equal(await quote.validate(call), false);
  assert.equal(await quote.execute(call, {}), undefined);
  call.args.change.kind = 'other';
  assert.equal(await quote.validate(call), true);
  call.args.node.child.booking = 'K8';
  assert.equal(await quote.validate(call), false);
});

test('nullable inputs can project a declared booking to its ID', async () => {
  const booking = z
    .object({ id: z.string() })
    .transform(value => value.id)
    .nullable();
  const quote = defineTerminalTool('quote', 'Quote', z.object({ booking }), input => input);
  const call = { name: 'quote', args: { booking: { id: 'K8' } } };
  assert.deepEqual(await quote.execute(call, {}), { booking: 'K8' });
});

test('a union accepts a declared array of records alongside a scalar array', async () => {
  const change = z.union([z.array(z.int()), z.array(z.object({ booking: z.string() }))]);
  const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), assert.fail);
  const call = { name: 'quote', args: { change: [{ booking: 'K8' }] } };
  assert.equal(await quote.validate(call), true);
  call.args.change[0].store = 'A';
  assert.equal(await quote.validate(call), false);
});

test('an ambiguous union cannot strip the target through its first branch', async () => {
  const change = z.union([z.object({ guests: z.int() }), z.object({ guests: z.int(), booking: z.string() })]);
  const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), assert.fail);
  const call = { name: 'quote', args: { change: { guests: 3, booking: 'K8' } } };
  assert.equal(await quote.validate(call), false);
  assert.equal(await quote.validate({ name: 'quote', args: { change: { guests: 3 } } }), true);
});

test('an enum discriminator rules out unrelated closed branches', async () => {
  const change = z.discriminatedUnion('kind', [
    z.object({ kind: z.enum(['selected', 'current']) }),
    z.object({ kind: z.literal('other'), booking: z.string() }),
  ]);
  const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), input => input);
  assert.equal(await quote.validate({ name: 'quote', args: { change: { kind: 'other', booking: 'K8' } } }), true);
});

test('a coercing union branch cannot silently drop a target', async () => {
  const change = z.union([z.object({ id: z.coerce.number() }), z.object({ id: z.string(), booking: z.string() })]);
  const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), assert.fail);
  const call = { name: 'quote', args: { change: { id: '1', booking: 'K8' } } };
  assert.equal(await quote.validate(call), false);
  assert.equal(await quote.execute(call, {}), undefined);
});

test('a regular union may rewrite literal fields before choosing a branch', async () => {
  for (const kind of [z.literal('one').catch('one'), z.preprocess(() => 'one', z.literal('one'))]) {
    const change = z.union([
      z.object({ kind, guests: z.int() }),
      z.object({ kind: z.literal('two'), guests: z.int(), booking: z.string() }),
    ]);
    const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), assert.fail);
    const call = { name: 'quote', args: { change: { kind: 'two', guests: 3, booking: 'K8' } } };
    assert.equal(await quote.validate(call), false);
    assert.equal(await quote.execute(call, {}), undefined);
  }
});

test('only the declared discriminator selects a branch, even with fallback fields', async () => {
  const change = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('one'), status: z.literal('selected').catch('selected') }),
    z.object({ kind: z.literal('two'), booking: z.string() }),
  ]);
  const schema = z.object({ change });
  const quote = defineTerminalTool('quote', 'Quote', schema, assert.fail);
  assert.deepEqual(Object.keys(quote.parameters.properties.change), ['oneOf']);
  const call = { name: 'quote', args: { change: { kind: 'one', status: 'other', booking: 'K8' } } };
  assert.equal(await quote.validate(call), false);
  assert.equal(await quote.execute(call, {}), undefined);
});

test('a preprocessor may synthesize a missing required field in a regular union', async () => {
  const change = z.union([
    z.object({ kind: z.preprocess(() => 'one', z.literal('one')), guests: z.int() }),
    z.object({ guests: z.int(), booking: z.string() }),
  ]);
  const quote = defineTerminalTool('quote', 'Quote', z.object({ change }), assert.fail);
  const call = { name: 'quote', args: { change: { guests: 3, booking: 'K8' } } };
  assert.equal(await quote.validate(call), false);
});

test('adapter fields preserve closed model inputs and the original MCP view', async () => {
  const schema = z
    .object({ change: z.object({ guests: z.int() }), scope: z.object({ shop: z.string() }) })
    .transform(input => input);
  const extended = pagedInput(schema);
  const quote = defineTerminalTool('quote', 'Quote', extended, input => input);
  const args = { change: { guests: 3 }, scope: { shop: 'A' } };
  assert.equal(await quote.validate({ name: 'quote', args }), true);
  for (const key of ['change', 'scope']) {
    const extra = { ...args, [key]: { ...args[key], booking: 'K8' } };
    assert.equal(await quote.validate({ name: 'quote', args: extra }), false);
    assert.equal(toolSchema(extended, 'input').parameters.properties[key].additionalProperties, undefined);
  }
});

function preview() {
  return { revision: '1', summary: 'Order', changes: {} };
}

test('legacy receipt hooks cannot turn into unapproved writes', () => {
  const definition = {
    kind: 'action',
    description: 'Order',
    inputSchema: z.object({}),
    approval: 'not_required',
    execute: assert.fail,
  };
  Object.defineProperty(definition, 'consume', { get: assert.fail });
  assert.throws(() => tool(definition), /consume/);
});

test('only a matching host grant can dispatch, and reconciliation uses that exact key', async () => {
  const writes = [],
    lookups = [];
  const { order } = bindTools({
    order: tool({
      kind: 'action',
      description: 'Order',
      inputSchema: z.object({ qty: z.number() }),
      preview,
      execute({ qty }, { idempotencyKey }) {
        writes.push([qty, idempotencyKey]);
        throw Error('lost response');
      },
      reconcile({ idempotencyKey }) {
        lookups.push(idempotencyKey);
        return 'completed';
      },
    }),
  });
  let available = true;
  const options = {
    context: {},
    async consumeApproval(name, args, shown) {
      if (!available || name !== 'order' || args.qty !== 1 || shown.revision !== '1') return;
      available = false;
      return 'order-1';
    },
  };
  for (const qty of [2, 1, 1]) await order({ qty }, options);
  assert.deepEqual(writes, [[1, 'order-1']]);
  assert.deepEqual(lookups, ['order-1']);
});

test('paged reads authorize each request and trusted composition keeps the original value', async () => {
  let allowed = true;
  let value = { rows: ['€'.repeat(360000)] };
  const definition = {
    enabled: true,
    kind: 'read',
    paginate: true,
    description: 'Read report',
    inputSchema: z.strictObject({ id: z.number().int() }),
    async execute(input) {
      assert.deepEqual(input, { id: 1 });
      return value;
    },
  };
  const { report: operation } = bindTools({ report: tool({ ...definition, enabled: () => allowed }) });
  const fetch = cursor => operation({ id: 1, cursor }, { context: {} });
  const first = await fetch(null);
  assert.ok(first.nextCursor);
  allowed = false;
  await assert.rejects(fetch(first.nextCursor), /disabled/);
  allowed = true;
  let page = first,
    text = first.text;
  while (page.nextCursor) {
    page = await fetch(page.nextCursor);
    text += page.text;
    assert.ok(text.length <= JSON.stringify(value).length);
  }
  assert.deepEqual(JSON.parse(text), value);
  value = { rows: ['updated'] };
  assert.deepEqual(await fetch(null), value);
  assert.deepEqual(await fetch(first.nextCursor), {
    text: JSON.stringify(value),
    nextCursor: null,
    restarted: true,
  });
  assert.throws(
    () => tool({ enabled: true, ...definition, inputSchema: definition.inputSchema.extend({ cursor: z.string() }) }),
    /native cursor/,
  );
  const atLeastOne = z.strictObject({ title: z.string().optional() }).refine(v => Object.values(v).some(Boolean));
  for (const inputSchema of [atLeastOne, z.looseObject({})]) {
    assert.throws(() => tool({ enabled: true, ...definition, inputSchema }), /explicit paging/);
  }
});

test('permissioned portable reads page after validation and recheck access', async () => {
  const received = [];
  let transforms = 0;
  const stock = tool({
    enabled: ctx => ctx.allowed,
    kind: 'read',
    paginate: true,
    description: 'Stock',
    inputSchema: z.strictObject({
      sku: z.string().transform(s => {
        transforms++;
        return s.trim();
      }),
    }),
    execute(input) {
      received.push(input);
      return { data: 'x'.repeat(10000) };
    },
  });
  const { stock: read } = bindTools({ stock });
  const input = { sku: ' red ' };
  const access = { context: { allowed: true } };
  const first = await read(input, access);
  assert.ok(first.nextCursor);
  const next = { ...input, cursor: first.nextCursor };
  await assert.rejects(read(next, { context: { allowed: false } }), /disabled/);
  assert.equal((await read(next, access)).nextCursor, null);
  assert.deepEqual(received, [{ sku: 'red' }, { sku: 'red' }]);
  assert.equal(transforms, 2);
  for (const kind of ['action', 'proposal'])
    assert.throws(
      () => tool({ enabled: true, kind, paginate: true, ...(kind === 'action' && { approval: 'not_required' }) }),
      /Only reads/,
    );
});

test('paging preserves rejection of incompatible policies', () => {
  const read = { kind: 'read', paginate: true, description: 'Stock', inputSchema: z.object({}) };
  assert.throws(() => tool(read), /execute/);
  for (const key of ['approve', 'approval', 'preview', 'needsApproval', 'constraints', 'reconcile', 'toModelOutput']) {
    assert.throws(() => bindTools({ stock: tool({ ...read, execute: () => 1, [key]: () => false }) }));
  }
});

test('paging preserves ISO date validation', async () => {
  const read = {
    kind: 'read',
    description: 'Schedule',
    execute: input => input,
    inputSchema: z.strictObject({ date: z.iso.date() }),
  };
  for (const tools of [{ schedule: tool(read) }, { schedule: tool({ ...read, paginate: true }) }]) {
    const { schedule: bound } = bindTools(tools);
    const input = {};
    await assert.rejects(bound({ ...input, date: 'today' }, { context: {} }), /Invalid arguments/);
    assert.deepEqual(await bound({ ...input, date: '2026-12-14' }, { context: {} }), {
      date: '2026-12-14',
    });
  }
});

test('inferred reads keep their paging contract', () => {
  const stock = tool({ description: 'Stock', inputSchema: z.object({}), paginate: true, execute: () => [] });
  assert.equal(bindTools({ stock }).stock.kind, 'read');
});

test('throwing and rejecting observers cannot consume an approval without dispatch', async () => {
  const writes = [];
  const action = { kind: 'action', inputSchema: z.object({}), description: 'Order' };
  const { order: direct } = bindTools({
    order: tool({ enabled: true, ...action, approval: 'not_required', execute: () => writes.push('direct') }),
  });
  const { order: operation } = bindTools({
    order: tool({
      ...action,
      preview,
      execute(_, { idempotencyKey }) {
        assert.equal(idempotencyKey, 'key');
        writes.push('receipt');
      },
    }),
  });
  for (const fail of ['throw', 'reject', 'getter']) {
    function options(context) {
      return {
        context,
        get onActionStart() {
          if (fail === 'getter') {
            writes.push('notify');
            throw Error('log');
          }
          return () => {
            writes.push('notify');
            if (fail === 'reject') return Promise.reject(Error('log'));
            throw Error('log');
          };
        },
      };
    }
    await adapterFor(direct)({}, options({}));
    const request = options({});
    request.consumeApproval = async () => 'key';
    await adapterFor(operation)({}, request);
    assert.deepEqual(writes.splice(0), ['notify', 'direct', 'notify', 'receipt']);
  }
});

test('a transformed class cannot lose its identity and spend a receipt during cloning', async () => {
  class Quantity {
    count = 1;
  }
  let consumed = 0;
  const config = {
    kind: 'action',
    description: 'Order',
    inputSchema: z.strictObject({ count: z.number().transform(() => new Quantity()) }),
  };
  const consume = async () => String(++consumed);
  const { order: direct } = bindTools({
    order: tool({ enabled: true, ...config, preview, execute: assert.fail }),
  });
  await assert.rejects(direct({ count: 1 }, { context: {}, consumeApproval: consume }), /JSON/);

  assert.equal(consumed, 0);
});

test('disabling automatic paging leaves native cursors intact', async () => {
  const read = {
    kind: 'read',
    paginate: false,
    description: 'Stock',
    inputSchema: z.strictObject({ cursor: z.number() }),
    execute: input => input,
  };
  {
    const stock = tool(read);
    const { stock: bound } = bindTools({ stock });
    const result = await bound({ cursor: 2 }, { context: {} });
    assert.deepEqual(result, { cursor: 2 });
  }
});

test('strict Valibot reads isolate paging fields', async () => {
  const v = await import('valibot');
  const { toStandardJsonSchema } = await import('@valibot/to-json-schema');
  const received = [];

  const stock = tool({
    enabled: true,
    kind: 'read',
    paginate: true,
    description: 'Stock',
    inputSchema: toStandardJsonSchema(
      v.strictObject({
        sku: v.pipe(
          v.string(),
          v.transform(s => s.trim()),
        ),
      }),
    ),
    execute(args) {
      received.push(args);
      return { data: 'x'.repeat(10000) };
    },
  });
  const { stock: read } = bindTools({ stock });
  const args = { sku: ' red ' };
  const access = { context: {} };
  const first = await read(args, access);
  assert.ok(first.nextCursor);
  assert.equal((await read({ ...args, cursor: first.nextCursor }, access)).nextCursor, null);
  await assert.rejects(read({ ...args, extra: 1 }, access), /Invalid arguments/);
  assert.deepEqual(received, [{ sku: 'red' }, { sku: 'red' }]);
});

test('ISO dates validate before an object-level transform', async () => {
  const { day } = bindTools({
    day: tool({
      kind: 'read',
      description: 'Day',
      inputSchema: z.object({ when: z.iso.date() }).transform(({ when }) => ({ day: when })),
      execute: args => args.day,
    }),
  });
  assert.equal(await day({ when: '2026-12-16' }, { context: {} }), '2026-12-16');
});

test('fallback validators cannot turn a non-object request into an approved action', async () => {
  const { reserve: operation } = bindTools({
    reserve: tool({
      kind: 'action',
      description: 'Reserve',
      inputSchema: z.object({ n: z.number() }).catch({ n: 42 }),
      preview: assert.fail,
      execute: assert.fail,
    }),
  });
  for (const args of [null, 'oops', [3], new Date()]) {
    const fields = [];
    assert.equal(
      await adapterFor(operation)(args, { context: {}, onInvalidArguments: keys => fields.push(keys) }),
      undefined,
    );
    assert.deepEqual(fields, [[]]);
  }
});

test('host and model reads share validated results, including asynchronous transformations', async () => {
  const read = tool({
    enabled: true,
    kind: 'read',
    description: 'Stock',
    paginate: true,
    inputSchema: z.strictObject({ sku: z.string() }),
    outputSchema: z.string().transform(async value => ({ quantity: Number(value) })),
    execute: async ({ sku }) => (sku === 'red' ? '12' : { private: 'secret' }),
  });
  const { stock: operation } = bindTools({ stock: read });
  assert.deepEqual(await operation({ sku: 'red' }, { context: {} }), { quantity: 12 });
  await assert.rejects(operation({ sku: 'blue' }, { context: {} }), { message: 'Invalid tool output' });
});

test('output schemas require a supported execution path', async () => {
  const options = {
    kind: 'read',
    description: 'Stock',
    inputSchema: z.object({}),
    outputSchema: z.object({}),
    execute: () => ({ secret: true }),
  };
  assert.throws(() => bindOperation({ ...options, name: 'stock' }), /outputSchema/);
  assert.throws(() => tool({ ...options, kind: 'action', approval: 'not_required' }), /outputSchema/);
  assert.throws(() => tool({ ...options, kind: 'proposal' }), /outputSchema/);
});

test('a rounded negative delta does not discard the completed action projection', async () => {
  const { adjust: operation } = bindTools({
    adjust: tool({
      kind: 'action',
      description: 'Adjust stock',
      inputSchema: z.strictObject({}),
      approval: 'not_required',
      execute: () => -0.1,
      toModelOutput: delta => ({ id: 'stock', delta: Math.round(delta) }),
    }),
  });
  assert.deepEqual(await adapterFor(operation)({}, {}), { status: 'completed', id: 'stock', delta: 0 });
});

test('action projections cannot flatten private nested objects or evaluate getters', async () => {
  class Row {
    secret = 'hidden';
    toJSON() {
      return {};
    }
  }
  let reads = 0;
  const disguised = {
    get toJSON() {
      reads++;
      delete this.toJSON;
      this.secret = 'hidden';
      return undefined;
    },
  };
  for (const row of [
    new Row(),
    disguised,
    {
      get secret() {
        reads++;
        return 'hidden';
      },
    },
  ]) {
    const { adjust: operation } = bindTools({
      adjust: tool({
        kind: 'action',
        description: 'Adjust stock',
        inputSchema: z.strictObject({}),
        approval: 'not_required',
        execute: () => row,
        toModelOutput: value => ({ row: value }),
      }),
    });
    assert.deepEqual(await adapterFor(operation)({}, {}), { status: 'completed' });
  }
  assert.equal(reads, 0);
});
