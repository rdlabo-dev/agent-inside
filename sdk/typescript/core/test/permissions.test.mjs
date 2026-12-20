import { openAiModels } from '../../../../examples/typescript/support/models.mjs';
import { bindOperation } from '../dist/tools/define.js';

import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureAgent as createAgent } from './runtime-fixture.mjs';
import { ToolKind, createAgent as createPublicAgent, tool } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import { localProvider as provider, skuProvider } from '../../../../examples/typescript/support/local-provider.mjs';
import { z } from 'zod';

const principal = { userId: 'alice', tenantId: 'org', scopeId: 'A' };
const { stock } = {
  stock: tool({
    enabled: ctx => ctx.canRead && ctx.canSeeCost,
    kind: ToolKind.Read,
    description: 'stock',
    inputSchema: z.object({ sku: z.string() }),
    execute: ({ sku }, { context }) => ({ sku, count: context.count }),
  }),
};
const tools = { stock };
const policy = {
  context: { count: 92, canRead: true, canSeeCost: true },
};

test('enabled requires all business conditions before an operation runs', async () => {
  const { stock: operation } = bindTools(tools);
  const args = { sku: 'red' };
  await assert.rejects(operation(args, { context: { canRead: false, canSeeCost: true } }), /disabled/);
  await assert.rejects(operation(args, { context: { canRead: true, canSeeCost: false } }), /disabled/);
  assert.equal((await operation(args, policy)).count, 92);
});

test('trusted scope, membership version and enabled tools partition history', async () => {
  const agent = createAgent({ provider, tools });
  const scope = ['org', 'alice', 'A', 'membership-1'];
  const first = await agent.thread({ scope }).run('red', { context: policy.context });
  assert.match(first.text, /92/);
  for (const index of scope.keys()) {
    const changed = scope.with(index, 'other');
    const turn = await agent.thread({ scope: changed, id: first.threadId }).run('red', { context: policy.context });
    assert.equal(turn.errorCode, 'thread_not_found');
    assert.equal(turn.usage.totalTokens, 0);
  }
  const thread = agent.thread({ id: first.threadId, scope });
  assert.equal((await thread.run('red', { context: async () => null })).errorCode, 'forbidden');
  assert.equal(
    (await thread.runStreamed('red', { context: { ...policy.context, canSeeCost: false } }).result).errorCode,
    'thread_not_found',
  );
});

test('authorize after acquiring the thread lock and refresh services for each turn', async () => {
  let count = 4;
  let locked = false;
  const rows = new Map();
  const context = async () => {
    assert.ok(locked);
    return { ...policy.context, count };
  };
  const agent = createAgent({
    provider,
    tools,
    storage: {
      conversations: {
        async withLock(key, work) {
          locked = true;
          count++;
          try {
            return await work();
          } finally {
            locked = false;
          }
        },
        async load(key) {
          return rows.get(key);
        },
        async save(key, state) {
          rows.set(key, state);
        },
      },
    },
  });
  const scope = ['alice', 'A'];
  const thread = agent.thread({ scope });
  scope[1] = 'B';
  const [first, second] = await Promise.all([thread.run('red', { context }), thread.run('red', { context })]);
  assert.match(first.text, /5 bottles/);
  assert.match(second.text, /6 bottles/);
  assert.equal(rows.size, 1);
});

test('rejoining with a new owner scope cannot read prior history or spend tokens on the stale thread', async () => {
  let membership = 'first';
  const agent = createAgent({ provider, tools });
  const handle = id => agent.thread({ scope: ['alice', membership], id });
  const settings = () => ({
    context: policy.context,
    limits: { tokenBudget: 999 },
  });
  const first = await handle().run('red', settings());
  assert.match(first.text, /92/);
  membership = 'second';
  const stale = await handle(first.threadId).run('red', settings());
  assert.equal(stale.errorCode, 'thread_not_found');
  assert.equal(stale.usage.totalTokens, 0);
  const next = await handle().run('red', settings());
  assert.match(next.text, /92/);
});

test('low-level builders never discard permission declarations', () => {
  const restricted = {
    name: 'stock',
    description: 'Stock',
    permissions: ['inventory.read'],
    inputSchema: z.object({}),
    execute: () => 5,
  };
  assert.throws(() => bindOperation({ ...restricted, kind: ToolKind.Read }), /permissions/);
  const { name, ...definition } = restricted;
  assert.throws(() => tool({ ...definition, kind: ToolKind.Read }), /permissions/);
  const action = { ...restricted, approval: 'not_required' };
  assert.throws(() => bindOperation({ ...action, kind: ToolKind.Action }), /permissions/);
});

test('reject misplaced auth, including inherited configuration', async () => {
  const auth = {};
  const model = {
    models: { routine: 's', reasoning: 'm', advanced: 'l' },
    decide: assert.fail,
    transport: assert.fail,
  };
  for (const access of [{ auth }, { principal }, { scope: ['private'] }, { allowedTools: [] }, { permissions: [] }]) {
    assert.throws(() => createPublicAgent({ model, ...access }), /Unsupported agent/);
    assert.throws(() => createPublicAgent(Object.assign(Object.create(access), { model })), /Unsupported agent/);
  }
  const agent = createPublicAgent({ model });
  const misplaced = { scope: ['tenant'], auth };
  assert.throws(() => agent.thread(misplaced), /auth/);
  await assert.rejects(agent.run('red', { auth }), /auth/);
  await assert.rejects(agent.thread().runStreamed('red', { auth }).result, /auth/);
});

test('delivery options cannot silently supply access to direct requests', async () => {
  const models = { routine: 's', reasoning: 'm', advanced: 'l' };
  const agent = createPublicAgent({ model: { models, decide: assert.fail, transport: assert.fail } });
  const access = { auth: {}, allowedTools: [] };
  for (const delivery of [access, Object.create(access), Object.defineProperty({}, 'auth', { value: {} })]) {
    const request = new Request('https://example.test', { method: 'POST', body: '{}' });
    await assert.rejects(agent.handle(request, delivery), /auth/);
  }
});

test('direct models reject misplaced limits before inference', async () => {
  const model = {
    models: { routine: 'a', reasoning: 'b', advanced: 'c' },
    decide: assert.fail,
    transport: assert.fail,
  };
  const agent = createPublicAgent({ model });
  for (const settings of [{ limits: { tokenBudget: 0 } }, { maxTokens: 0 }]) {
    assert.throws(() => createPublicAgent({ model, ...settings }), /Unsupported agent/);
    assert.throws(() => agent.thread({ scope: ['x'], ...settings }), /limit|tokens/i);
  }
  const thread = agent.thread();
  const invalid = { maxTurnTokens: 0 };
  await assert.rejects(thread.run('red', invalid), /maxTurnTokens/);
  await assert.rejects(thread.runStreamed('red', invalid).result, /maxTurnTokens/);
  await assert.rejects(agent.handle(new Request('https://example.test'), invalid), /maxTurnTokens/);
});

test('structured definitions reject unsupported paging on registration', () => {
  const options = {
    name: 'stock',
    description: 'Stock',
    inputSchema: z.object({}),
    paginate: true,
    execute: () => 1,
  };
  assert.throws(() => bindOperation(options), /paginate/);
});

test('spreading a protected operation into a new definition cannot strip permissions', () => {
  const read = { kind: ToolKind.Read, description: 'Stock', inputSchema: z.object({}), execute: () => 12 };
  const guarded = tool({ ...read, enabled: false });
  assert.throws(() => tool({ ...guarded, ...read }), TypeError);
});

for (const when of ['generation', 'approval', 'resume']) {
  test('a revoked grant during ' + when + ' stops a pending write', async () => {
    const { actionSdk, lockedStore } = await import('./action-fixture.mjs');
    let granted = true,
      writes = 0,
      approvals = 0;
    const provider = actionSdk([]);
    const generate = provider.models.routine.doGenerate.bind(provider.models.routine);
    provider.models.routine.doGenerate = async request => {
      if (when === 'generation') granted = false;
      return generate(request);
    };
    const context = async () => ({ granted });
    const reserve = tool({
      enabled: ctx => ctx.granted,
      kind: ToolKind.Action,
      description: 'Reserve',
      inputSchema: z.object({ sku: z.string() }),
      ...(when !== 'resume' && { approval: 'not_required' }),
      preview() {
        approvals++;
        if (when === 'approval' || approvals === 2) granted = false;
        return { summary: 'Reserve red', revision: '1', changes: {} };
      },
      execute() {
        writes++;
        return 'written';
      },
    });
    const agent = createAgent({
      provider,
      tools: { reserve },
      storage: { conversations: lockedStore() },
      execution: { version: '1', checkpoints: true },
    });
    const thread = agent.thread({ scope: ['alice'] });
    const first = await thread.run('Reserve red', { context });
    const result =
      when === 'resume'
        ? await thread.resume({ interruptId: first.interrupt.interruptId, approved: true }, { context })
        : first;
    assert.equal(writes, 0);
    assert.equal(approvals, { generation: 0, approval: 1, resume: 2 }[when]);
    assert.equal(result.errorCode, 'forbidden');
  });
}

test('a Workers read cannot use the membership that offered it after revocation', async () => {
  const { workersProvider } = await import('@agent-inside/core/cloudflare');
  let active = true,
    reads = 0;
  const context = async () => (active ? policy.context : null);
  const tools = {
    stock: tool({
      enabled: true,
      kind: ToolKind.Read,
      description: 'Stock',
      inputSchema: z.object({}),
      execute: () => ++reads,
    }),
  };
  const provider = workersProvider(
    {
      async run(_, body) {
        if (body.questions) {
          const choice = choice => ({ type: 'choice', choice, confidence: 1 });
          const answers = body.questions.difficulty
            ? { difficulty: choice('routine'), read: choice('stock') }
            : { review: choice('accept') };
          return { result: { answers, usage: { input_tokens: 3, output_tokens: 1 } } };
        }
        assert.ok(body.tools.some(tool => tool.name === 'stock'));
        active = false;
        return {
          status: 'completed',
          output: [{ type: 'function_call', name: 'stock', arguments: '{}' }],
          usage: { total_tokens: 5 },
        };
      },
    },
    'offline',
    { models: openAiModels('') },
  );
  const result = await createAgent({ provider, tools }).run('Stock?', { context });
  assert.equal(active, false);
  assert.equal(reads, 0);
  assert.equal(result.errorCode, 'forbidden');
});

test('a grant revoked during async input validation stops the underlying read', async () => {
  let granted = true,
    reads = 0;
  const context = async () => (granted ? policy.context : null);
  const stock = tool({
    enabled: true,
    kind: ToolKind.Read,
    description: 'Stock',
    inputSchema: z.object({
      sku: z.string().refine(async () => {
        granted = false;
        return true;
      }),
    }),
    execute: () => ++reads,
  });
  const result = await createAgent({ provider, tools: { stock } }).run('red', { context });
  assert.equal(granted, false);
  assert.equal(reads, 0);
  assert.equal(result.errorCode, 'forbidden');
});

test('revocation during preview prevents disclosure without an extra review callback', async () => {
  const { actionSdk, lockedStore } = await import('./action-fixture.mjs');
  let active = true;
  const agent = createAgent({
    provider: actionSdk([]),
    tools: {
      reserve: tool({
        enabled: ctx => ctx.canRead,
        kind: ToolKind.Action,
        description: 'Reserve',
        inputSchema: z.object({ sku: z.string() }),
        preview() {
          active = false;
          return { revision: '1', summary: 'Private', changes: {} };
        },
        execute: assert.fail,
      }),
    },
    storage: { conversations: lockedStore() },
    execution: { version: '1' },
  });
  const result = await agent
    .thread({ scope: ['alice'] })
    .run('Reserve red', { context: async () => ({ canRead: active }) });
  assert.equal(active, false);
  assert.equal(result.interrupt, undefined);
  assert.equal(result.errorCode, 'forbidden');
});

test('AI SDK offers each automatic forecast with its action', async () => {
  const seen = [];
  function change(description) {
    return tool({
      enabled: ctx => ctx.write,
      kind: ToolKind.Action,

      description,
      inputSchema: z.object({ sku: z.string() }),
      approval: () => 'not_required',
      previewInChat: true,
      preview({ sku }) {
        seen.push(description);
        return { revision: 'private', summary: sku, changes: { count: { after: 2 } } };
      },
      execute: assert.fail,
    });
  }
  const reserve = change('Reserve'),
    release = change('Release');
  const tools = {
    reserve,
    release,
  };
  const context = () => ({ write: true });
  const provider = skuProvider('preview_release', value => JSON.stringify(value));
  provider.decide = skuProvider('other', String).decide;
  const { lockedStore } = await import('./action-fixture.mjs');
  const agent = createAgent({
    provider,
    tools,
    storage: { conversations: lockedStore() },
    execution: { version: '1' },
  });
  const result = await agent.thread({ scope: ['alice'] }).run('red', { context });
  assert.deepEqual(seen, ['Release']);
  assert.match(result.text, /red/);
  assert.doesNotMatch(result.text, /private/);
  const calls = provider.models.routine.doGenerateCalls;
  assert.deepEqual(calls[0].tools.map(t => t.name).sort(), [
    'preview_release',
    'preview_reserve',
    'release',
    'reserve',
  ]);
  assert.doesNotMatch(calls[0].tools.find(t => t.name === 'release').description, /required confirmation/);
  assert.match(calls[0].tools.find(t => t.name === 'preview_release').description, /call release directly/);
});

test('authenticated chat uses fresh availability before executing a selected read', async () => {
  let calls = 0;
  let checks = 0;
  const scoped = {
    stock: tool({
      kind: ToolKind.Read,
      description: 'stock',
      inputSchema: z.object({ sku: z.string() }),
      enabled: ({ open }) => open,
      execute: () => ++calls,
    }),
  };
  const context = async () => ({ open: ++checks === 1 });
  const agent = createAgent({ provider, tools: scoped });
  assert.equal((await agent.thread({ scope: ['alice'] }).run('red', { context })).errorCode, 'forbidden');
  assert.equal(calls, 0);
});

test('standalone tools reject disabled or asynchronous predicates before dispatch', async () => {
  let calls = 0;
  for (const enabled of [
    false,
    () => false,
    () => null,
    async () => true,
    () => {
      throw new Error('unavailable');
    },
  ]) {
    const { read: op } = bindTools({
      read: tool({
        kind: ToolKind.Read,
        description: 'stock',
        inputSchema: z.object({}),
        enabled,
        execute: () => ++calls,
      }),
    });
    await assert.rejects(op({}, { context: {} }), /disabled|synchronous boolean|unavailable/);
  }
  assert.equal(calls, 0);
});

test('a misspelled enabled policy cannot silently expose a tool', () => {
  assert.throws(
    () => tool({ kind: ToolKind.Read, description: 'Check', enable: false, execute: assert.fail }),
    /Unsupported tool setting: enable/,
  );
});

test('one named map preserves app and chat availability with the current context', async () => {
  const bound = bindTools(tools, { preview: true });
  const agent = createAgent({ provider, tools: bound });
  assert.equal((await bound.stock({ sku: 'red' }, policy)).count, 92);
  assert.match((await agent.run('red', policy)).text, /92/);
  const context = { ...policy.context, canRead: false };
  await assert.rejects(bound.stock({ sku: 'red' }, { context }), /disabled/);
  assert.doesNotMatch((await agent.run('red', { context })).text, /92/);
});
