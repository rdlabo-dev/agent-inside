import { adapterFor } from '../dist/tools/adapter.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { tool, ToolKind } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';

function fixture(onPreview) {
  const calls = [];
  const context = { allowed: true, revision: 'internal-1', warnings: [], needsApproval: false };
  const change = tool({
    kind: ToolKind.Action,
    description: 'Change stock',
    enabled: ctx => ctx.allowed,
    inputSchema: z.object({ count: z.string().transform(Number), sku: z.string().default('a') }),
    approval: (_, { context }) => (context.needsApproval ? 'required' : 'not_required'),
    preview({ count }, { context }) {
      calls.push('preview');
      onPreview?.(context);
      return {
        revision: context.revision,
        summary: 'Stock',
        changes: { count: { after: count } },
        warnings: context.warnings,
      };
    },
    execute({ count }, { expectedVersion }) {
      calls.push(expectedVersion);
      return { count, privateNote: 'private' };
    },
    toModelOutput: ({ count }) => ({ count }),
    outputSchema: z.object({ count: z.number() }),
  });
  const definitions = { change, other: change };
  return { calls, context, definitions, input: { count: '10' }, tools: bindTools(definitions, { preview: true }) };
}

test('direct preview matches normalized inputs across requests without disclosing revision', async () => {
  const { calls, context, definitions, tools, input } = fixture();
  const { preview, hash } = await tools.change.preview(input, { context });
  assert.deepEqual(preview, { summary: 'Stock', changes: { count: { after: 10 } }, warnings: [] });
  assert.equal(typeof hash, 'string');
  assert.deepEqual(calls, ['preview']);
  const next = bindTools(definitions, { preview: true });
  assert.deepEqual(await next.change({ sku: 'a', count: '010' }, { context, hash }), {
    status: 'completed',
    output: { count: 10 },
  });
  assert.deepEqual(calls, ['preview', 'preview', 'internal-1']);
});

test('missing, stale or unrelated hashes cannot consume approval or dispatch', async () => {
  const { calls, context, tools, input } = fixture();
  const { hash } = await tools.change.preview(input, { context });
  const options = {
    context,
    hash,
    async consumeApproval() {
      calls.push('consume');
      return 'id';
    },
  };
  await assert.rejects(tools.change(input, { context }), /hash/i);
  await assert.rejects(tools.change(input, { context, consumeApproval: options.consumeApproval }), /hash/i);
  for (const run of [
    () => tools.other(input, options),
    () => tools.change({ ...input, sku: 'b' }, options),
    () => tools.change(input, { ...options, context: { ...context, revision: 'internal-2' } }),
    () => tools.change(input, { ...options, context: { ...context, warnings: ['new'] } }),
    () => tools.change(input, { ...options, context: { ...context, needsApproval: true } }),
  ])
    assert.deepEqual(await run(), { status: 'preview_mismatch' });
  assert.ok(calls.every(call => call === 'preview'));
  context.allowed = false;
  await assert.rejects(tools.change.preview(input, { context }), /disabled/);
  await assert.rejects(tools.change(input, options), /disabled/);
});

test('matching preview never replaces approval or its post-consumption recheck', async () => {
  const { calls, context, tools, input } = fixture();
  context.needsApproval = true;
  const { hash } = await tools.change.preview(input, { context });
  assert.deepEqual(await tools.change(input, { context, hash }), { status: 'confirmation_required' });
  assert.deepEqual(
    await tools.change(input, {
      context,
      hash,
      async consumeApproval() {
        calls.push('consume');
        context.revision = 'changed';
        return 'id';
      },
    }),
    { status: 'preview_mismatch' },
  );
  assert.deepEqual(calls, ['preview', 'preview', 'preview', 'consume', 'preview']);
});

test('direct preview is opt-in and missing previews fail at registration', async () => {
  const { context, input, definitions } = fixture();
  const normal = bindTools(definitions);
  assert.equal((await normal.change(input, { context })).status, 'completed');
  const noPreview = tool({ kind: ToolKind.Action, approval: 'not_required', description: 'Fast', execute: () => 123 });
  assert.throws(() => bindTools({ fast: noPreview }, { preview: true }), /fast/);
  assert.throws(() => bindTools({ different: normal.change }), /rename/);
  assert.throws(() => bindTools(definitions, { preview: 'true' }), /boolean/);
  assert.throws(() => bindTools(definitions, { requirePreview: true }), /Unsupported/);
  assert.deepEqual(await bindTools({ noPreview }).noPreview({}, { context }), { status: 'completed' });
  await assert.rejects(normal.change.preview({}, { context }), /Invalid arguments/);
  await assert.rejects(normal.change({}, { context }), /Invalid arguments/);
});

test('direct calls preserve the public receipt and never retry a failed projection', async () => {
  let writes = 0;
  const job = tool({
    kind: ToolKind.Action,
    description: 'Change',
    approval: 'not_required',
    execute() {
      writes++;
      return { private: true };
    },
    toModelOutput() {
      throw new Error('secret');
    },
  });
  assert.deepEqual(await bindTools({ job }).job({}, { context: {} }), { status: 'completed', outputOmitted: true });
  assert.equal(writes, 1);
});

test('a version conflict at commit requires a new preview and never repeats the write', async () => {
  let attempts = 0;
  const update = tool({
    kind: ToolKind.Action,
    description: 'Save',
    approval: 'not_required',
    preview: () => ({ revision: 'r', summary: 'Save', changes: {} }),
    execute() {
      attempts++;
      return { status: 'version_conflict' };
    },
  });
  const tools = bindTools({ update }, { preview: true });
  const { hash } = await tools.update.preview({}, { context: {} });
  await assert.rejects(tools.update({}, { context: {} }), /hash/);
  assert.deepEqual(await tools.update({}, { context: {}, hash }), { status: 'preview_mismatch' });
  assert.equal(attempts, 1);
});

test('a second direct binding cannot replace the hash policy', () => {
  const { tools, definitions, calls } = fixture();
  assert.equal(bindTools(tools).change, tools.change);
  assert.throws(() => bindTools({ change: tools.change }, { preview: false }), /already bound/);
  assert.throws(() => bindTools(bindTools(definitions), { preview: true }), /already bound/);
  assert.deepEqual(calls, []);
});

test('a failed lookup after dispatch leaves the outcome unknown', async () => {
  let writes = 0,
    lookups = 0;
  const save = tool({
    kind: ToolKind.Action,
    description: 'Save',
    preview: () => ({ summary: 'Save', revision: '1', changes: {} }),
    execute() {
      writes++;
      throw Error('lost response');
    },
    reconcile() {
      lookups++;
      throw Error('lookup offline');
    },
  });
  const tools = bindTools({ save }, { preview: true });
  const context = {};
  const { hash } = await tools.save.preview({}, { context });
  assert.deepEqual(await tools.save({}, { context, hash, consumeApproval: async () => 'once' }), {
    status: 'outcome_unknown',
  });
  assert.deepEqual([writes, lookups], [1, 1]);
});

test('a shared adapter call needs a valid host approval when it has no preview hash', async () => {
  const { tools, context, calls, input } = fixture();
  const { change } = bindTools(tools);
  await assert.rejects(adapterFor(change)(input, { context }), /hash/);
  assert.deepEqual(calls, []);
  const result = await adapterFor(change)(input, { context, consumeApproval: async () => undefined });
  assert.equal(result.status, 'confirmation_required');
  assert.deepEqual(calls, ['preview']);
});

test('a direct preview cannot disclose a result after access is revoked', async () => {
  const { tools, input, context, calls } = fixture(ctx => {
    ctx.allowed = false;
  });
  await assert.rejects(tools.change.preview(input, { context }), /disabled/);
  assert.deepEqual(calls, ['preview']);
});

test('the host can withdraw access while the direct preview is running', async () => {
  const { tools, input, context, calls } = fixture();
  const reauthorize = async () => {
    if (calls.length) throw new Error('Access withdrawn');
  };
  await assert.rejects(tools.change.preview(input, { context, reauthorize }), /Access withdrawn/);
  assert.deepEqual(calls, ['preview']);
});

test('direct reads withhold results if access changes during lookup', async () => {
  const context = { allowed: true };
  const stock = tool({
    kind: ToolKind.Read,
    description: 'Stock',
    enabled: ctx => ctx.allowed,
    execute() {
      context.allowed = false;
      return 42;
    },
  });
  await assert.rejects(bindTools({ stock }).stock({}, { context }), /disabled/);
});

test('revocation during projection withholds the output without retrying a completed write', async () => {
  const context = { allowed: true };
  let writes = 0;
  const save = tool({
    kind: ToolKind.Action,
    description: 'Save',
    enabled: ctx => ctx.allowed,
    approval: 'not_required',
    execute: () => ++writes,
    async toModelOutput(id) {
      context.allowed = false;
      return { id };
    },
  });
  assert.deepEqual(await bindTools({ save }).save({}, { context }), { status: 'completed', outputOmitted: true });
  assert.equal(writes, 1);
});

test('context-free bindings have one public call path and fresh context per call', async () => {
  const lookup = tool({ kind: ToolKind.Read, description: 'Lookup', execute: (_, { context }) => context });
  const save = tool({
    kind: ToolKind.Action,
    description: 'Save',
    approval: 'not_required',
    preview: () => ({ revision: '1', summary: 'Save', changes: {} }),
    execute: () => 1,
  });
  const tools = bindTools({ lookup, save }, { preview: true });
  for (const bound of Object.values(tools)) assert.equal('execute' in bound, false);
  const first = await tools.lookup({});
  assert.deepEqual(first, {});
  assert.notEqual(await tools.lookup({}, { abortSignal: new AbortController().signal }), first);
  const { hash } = await tools.save.preview({});
  await assert.rejects(tools.save({}), /hash/);
  assert.deepEqual(await tools.save({}, { hash }), { status: 'completed' });
  assert.deepEqual(await bindTools({ save }).save({}), { status: 'completed' });
});
