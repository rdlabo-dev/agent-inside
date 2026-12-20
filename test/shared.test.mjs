import { sdkOptions, scenarioAgent as createAgent } from './model-fixture.mjs';
import { openAiModels } from '../examples/typescript/support/models.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tool, ToolKind } from '@agent-inside/core';

import { bindTools } from '@agent-inside/core/tools';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';
import { connect, localAuth, principal } from '../examples/typescript/support/local-auth.mjs';
import { Scope, tools } from '../examples/typescript/support/staff.mjs';
import { inventoryScreen, publicHistory } from '../examples/typescript/screen.mjs';
import { workersProvider } from '@agent-inside/core/cloudflare';
import { actionSdk, lockedStore } from '../sdk/typescript/core/test/action-fixture.mjs';
import { runOfflineExample } from './offline-example.mjs';

for (const heading of ['Compare chat and MCP offline', 'Run the booking demo offline']) {
  test('TypeScript matches the shared guide: ' + heading, () => {
    const section = readFileSync(new URL('../docs/README.md', import.meta.url), 'utf8')
      .split('## ' + heading)[1]
      .split('\n## ')[0];
    const file = section.match(/^node examples\/typescript\/([\w-]+\.mjs)$/m)[1];
    const expected = section.split('```text')[1].split('```')[0].trim();
    assert.deepEqual(runOfflineExample(file).split(/\r?\n/), expected.split(/\r?\n/));
  });
}

test('chat and MCP use the current listener’s library on each request', () => {
  const output = runOfflineExample('music.mjs');
  assert.deepEqual(output.split(/\r?\n/), [
    'Mia | Chat: Midnight Train | MCP: Midnight Train',
    'Leo | Chat: Paper Planes | MCP: Paper Planes',
  ]);
});

test('a second permissioned read works offline without changing the model or MCP handler', () => {
  const output = runOfflineExample('shared.mjs', 'shortage');
  const expected = JSON.stringify({ sku: 'red', missing: 8 });
  assert.equal(output, 'Chat: ' + expected + '\nMCP: ' + expected);
});

const ownerScope = { scope: [principal.tenantId, principal.userId] };
async function setup(t, confirmation = false, skuSchema = z.string(), preview = false) {
  const writes = [],
    log = [];
  let active = true;
  const auth = localAuth(async owner => {
    assert.deepEqual(owner, principal);
    return {
      context: ({ scopes }) => ({ shop: owner.tenantId, active: scopes.includes('stock.write') }),
      canIssueTokens: true,
      scopes: active ? ['stock.write'] : [],
      consumeApproval: async () => (confirmation ? undefined : 'approved-reservation'),
      credentialVersion: 'membership',
      accessVersion: active ? '1' : '2',
    };
  });
  const tools = bindTools(
    {
      reserve: tool({
        enabled: ctx => ctx.active,
        kind: ToolKind.Action,
        description: 'Reserve stock',
        inputSchema: z.strictObject({ sku: skuSchema }),
        ...(!confirmation && { approval: 'not_required' }),
        preview: () => ({ summary: 'Reserve red', revision: '1', changes: {} }),
        execute({ sku }, { context }) {
          writes.push([context.shop, sku]);
          return { count: 11, privateId: 'never-publish' };
        },
        reply: ({ count }) => `Reserved. ${count} remain.`,
        toModelOutput: ({ count }) => ({ remainingStock: count }),
      }),
    },
    { preview },
  );
  const agent = createAgent({ model: sdkOptions(actionSdk(log)), tools }).threads(
    { conversations: lockedStore() },
    { version: '1' },
  );
  const mcp = createMcpServer({ name: 'shop', version: '1', tools, auth });
  const client = await connect(mcp, auth, ['stock.write']);
  t.after(() => client.close());
  const call = () => client.callTool({ name: 'reserve', arguments: { sku: 'red' } });
  return {
    agent,
    settings: { context: async () => ({ shop: principal.tenantId, active }) },
    operation: tools.reserve,
    client,
    call,
    writes,
    log,
    revoke() {
      active = false;
    },
  };
}

test('one preview-enabled action serves direct, chat and MCP calls with independent approvals', async t => {
  const { agent, settings, call, writes, log, operation } = await setup(t, false, z.string(), true);
  const turn = await agent.thread(ownerScope).run('Reserve red', settings);
  assert.equal(turn.finishReason, 'completed');
  assert.equal(turn.text, 'Reserved. 11 remain.');
  assert.doesNotMatch(JSON.stringify(log), /remainingStock|11 remain/);
  assert.equal(writes.length, 1);
  const result = await call();
  assert.deepEqual(result.structuredContent, { status: 'completed', remainingStock: 11 });
  assert.doesNotMatch(JSON.stringify([turn, log, result]), /never-publish/);
  const context = await settings.context();
  const input = { sku: 'red' };
  await assert.rejects(operation(input, { context }), /hash/);
  const { hash } = await operation.preview(input, { context });
  assert.deepEqual(await operation(input, { context, hash }), { status: 'completed', output: { remainingStock: 11 } });
  assert.deepEqual(writes, [
    ['shop', 'red'],
    ['shop', 'red'],
    ['shop', 'red'],
  ]);
});

test('MCP cannot consume a pending chat confirmation', async t => {
  const { agent, settings, call, writes } = await setup(t, true);
  const thread = agent.thread(ownerScope);
  const turn = await thread.run('Reserve red', settings);
  assert.equal(turn.finishReason, 'interrupted');
  assert.deepEqual((await call()).structuredContent, { status: 'confirmation_required' });
  assert.equal(writes.length, 0);
  const decision = { interruptId: turn.interrupt.interruptId, approved: true };
  assert.equal((await thread.resume(decision, settings)).finishReason, 'completed');
  await thread.resume(decision, settings);
  assert.deepEqual(writes, [['shop', 'red']]);
});

test('permission removal hides a listed MCP tool and blocks the pending chat write', async t => {
  const { agent, settings, client, call, writes, revoke } = await setup(t, true);
  const thread = agent.thread(ownerScope);
  const turn = await thread.run('Reserve red', settings);
  assert.equal(turn.finishReason, 'interrupted');
  assert.deepEqual(
    (await client.listTools()).tools.map(tool => tool.name),
    ['reserve'],
  );
  revoke();
  assert.deepEqual((await client.listTools()).tools, []);
  await assert.rejects(call(), /Unknown tool/);
  const resumed = await thread.resume({ interruptId: turn.interrupt.interruptId, approved: true }, settings);
  assert.equal(resumed.errorCode, 'thread_not_found');
  assert.equal(writes.length, 0);
});

for (const cancel of [false, true])
  test('saved approval after disconnect, explicit cancellation=' + cancel, async t => {
    const { agent, settings, writes, operation, client, log } = await setup(t, true);
    const controller = new AbortController();
    const thread = agent.thread(ownerScope);
    const run = thread.runStreamed('reserve red', {
      ...settings,
      signal: controller.signal,
      onEvent(e) {
        if (e.type === 'interrupt.created') controller.abort();
      },
    });
    for await (const _event of run.events) break;
    const { interrupt } = await run.result;
    assert.ok(controller.signal.aborted);
    const access = { context: { shop: 'shop', active: true } };
    const args = { sku: 'red' };
    await assert.rejects(operation(args, { context: { ...access.context, active: false } }), /disabled/);
    await assert.rejects(operation({ sku: 1 }, access), /Invalid arguments/);
    assert.deepEqual(await operation(args, access), { status: 'confirmation_required' });
    assert.equal((await client.callTool({ name: 'reserve', arguments: { sku: 1 } })).isError, true);
    assert.equal(writes.length, 0);
    const device = agent.thread({ ...ownerScope, id: thread.id });
    const approval = { interruptId: interrupt.interruptId, approved: true };
    const calls = log.length;
    if (cancel) await device.resume({ ...approval, approved: false }, settings);
    const turn = await thread.resume(approval, settings);
    assert.equal(turn.finishReason === 'completed', !cancel);
    assert.equal(log.length, calls);
    assert.deepEqual(writes, cancel ? [] : [['shop', 'red']]);
  });

test('approval cannot rebuild the order from a changed selection', async t => {
  const { agent, settings, writes, log } = await setup(t, true);
  const thread = agent.thread(ownerScope);
  const { interrupt } = await thread.run('reserve red', settings);
  const saved = { interruptId: interrupt.interruptId, approved: true };
  const calls = log.length;
  assert.throws(() => thread.resume({ ...saved, args: { sku: 'blue' } }), TypeError);
  assert.equal(writes.length, 0);
  await thread.resume(saved, settings);
  assert.deepEqual(writes, [['shop', 'red']]);
  assert.equal(log.length, calls);
});

test('MCP requires explicit availability even for an otherwise public chat tool', () => {
  const auth = localAuth(async () => null);
  const tools = {
    stock: tool({
      kind: ToolKind.Read,
      description: 'Stock',
      inputSchema: z.object({}),
      execute: () => 12,
    }),
  };
  assert.notEqual(bindTools(tools).stock, bindTools(tools).stock);
  assert.equal(bindTools(tools).stock.enabled, undefined);
  assert.doesNotThrow(() => createAgent({ model: sdkOptions(actionSdk([])), tools }));
  assert.throws(() => createMcpServer({ name: 'inventory', version: '1', tools, auth }), /enabled/);
});

test('async validation runs once per dispatch and again on the saved input at approval', async t => {
  let calls = 0,
    valid = true;
  const sku = z.string().refine(async value => {
    calls++;
    return valid && value === 'red';
  });
  const { agent, settings, client, writes, call } = await setup(t, true, sku);
  const thread = agent.thread(ownerScope);
  const pending = await thread.run('reserve red', settings);
  assert.equal(pending.finishReason, 'interrupted');
  assert.equal(calls, 1);
  const result = await call();
  assert.equal(result.structuredContent.status, 'confirmation_required');
  assert.equal(calls, 2);
  const bad = await client.callTool({ name: 'reserve', arguments: { sku: 'blue' } });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /sku/);
  assert.equal(calls, 3);
  valid = false;
  await thread.resume({ interruptId: pending.interrupt.interruptId, approved: true }, settings);
  assert.equal(calls, 4);
  assert.deepEqual(writes, []);
});

test('shared async tool schemas admit valid calls once and reject invalid calls before writes', async t => {
  let checks = 0;
  const sku = z.string().refine(async value => {
    checks++;
    return value === 'red';
  });
  const { agent, settings, call, writes } = await setup(t, false, sku);
  assert.equal((await agent.thread(ownerScope).run('reserve red', settings)).finishReason, 'completed');
  assert.equal(checks, 1);
  assert.equal((await call()).structuredContent.status, 'completed');
  assert.equal(checks, 2);
  assert.equal(writes.length, 2);
  const denied = await setup(
    t,
    false,
    z.string().refine(async () => false),
  );
  await denied.agent.thread(ownerScope).run('reserve red', denied.settings);
  assert.deepEqual(denied.writes, []);
});

test('the screen example projects only public facts', () => {
  const rows = [
    { id: 'q', speaker: 'user', time: 1, text: 'red' },
    {
      id: 'a',
      speaker: 'assistant',
      replyTo: 'q',
      time: 2,
      text: 'private',
      context: '12 bottles',
      sku: 'red',
      internalId: 42,
    },
  ];
  const packed = publicHistory(rows);
  assert.deepEqual(packed, [['red', '12 bottles']]);
  assert.doesNotMatch(JSON.stringify(packed), /private|internalId/);
});

test('public dialogue follows question order and explicit reply IDs', () => {
  const rows = [
    { id: 'q1', speaker: 'user', text: 'red' },
    { id: 'q2', speaker: 'user', text: 'white' },
    { speaker: 'assistant', replyTo: 'other', context: 'unrelated' },
    { speaker: 'assistant', replyTo: 'q2', context: '3' },
    { speaker: 'assistant', replyTo: 'q1', context: '12' },
  ];
  assert.deepEqual(publicHistory(rows), [
    ['red', '12'],
    ['white', '3'],
  ]);
  assert.throws(() => publicHistory([...rows, rows.at(-1)]), /Ambiguous/);
  assert.throws(() => publicHistory([...rows, { ...rows[0], text: 'another question' }]), /Ambiguous/);
});

test('screen and MCP share the same read and honor permission removal on the next request', async t => {
  const reads = [];
  const inventory = {
    count(sku) {
      reads.push(sku);
      return 12;
    },
  };
  const choice = choice => ({ type: 'choice', choice, confidence: 1 });
  const provider = workersProvider(
    {
      async run(_, body) {
        if (body.questions) {
          const answers = body.questions.difficulty
            ? { difficulty: choice('routine'), read: choice('stock') }
            : { review: choice('accept') };
          return { result: { answers, usage: { input_tokens: 3, output_tokens: 1 } } };
        }
        const offered = body.tools.some(tool => tool.name === 'stock');
        if (!allowed) assert.equal(offered, false);
        const name = offered ? 'stock' : 'answer_question';
        const args = name === 'stock' ? { sku: 'red' } : { message: 'red: 12 bottles' };
        return {
          status: 'completed',
          output: [{ type: 'function_call', name, arguments: JSON.stringify(args) }],
          usage: { total_tokens: 5 },
        };
      },
    },
    'offline',
    { models: openAiModels('') },
  );
  let allowed = true;
  function access() {
    return {
      context: ({ scopes }) => ({ inventory, canReadInventory: scopes.includes(Scope.Read) }),
      canIssueTokens: true,
      scopes: allowed ? [Scope.Read] : [],
      accessVersion: allowed ? '1' : '2',
      credentialVersion: 'member',
    };
  }
  const screen = inventoryScreen(provider);
  const response = await screen.handle(
    new Request('https://example.test/screen', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'How many red bottles?' }),
    }),
    { context: access().context(access()) },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(reads, ['red']);
  assert.deepEqual((await response.json()).data, { text: 'red: 12 bottles', finishReason: 'completed' });

  const auth = localAuth(async () => access());
  const mcp = createMcpServer({ name: 'shop', version: '1', tools, auth });
  const client = await connect(mcp, auth, [Scope.Read]);
  t.after(() => client.close());
  const call = () => client.callTool({ name: 'stock', arguments: { sku: 'red' } });
  assert.deepEqual((await call()).structuredContent, { sku: 'red', count: 12 });
  assert.deepEqual(reads, ['red', 'red']);

  allowed = false;
  await screen.run('Check again', { context: access().context(access()) });
  await assert.rejects(call());
  assert.deepEqual(reads, ['red', 'red']);
});

test('authenticated MCP advertises the application ISO date schema', async t => {
  const auth = localAuth(async () => ({
    context: ({ scopes }) => ({ canRead: scopes.includes(Scope.Read) }),
    canIssueTokens: true,
    scopes: [Scope.Read],
    accessVersion: '1',
  }));
  const stock = tool({
    enabled: ctx => ctx.canRead,
    kind: ToolKind.Read,
    description: 'Read stock',
    inputSchema: z.strictObject({ date: z.iso.date() }),
    execute: ({ date }) => ({ date }),
  });
  const tools = { stock };
  const mcp = createMcpServer({ name: 'shop', version: '1', tools, auth });
  const client = await connect(mcp, auth, [Scope.Read]);
  t.after(() => client.close());
  const { date } = (await client.listTools()).tools[0].inputSchema.properties;
  assert.equal(date.type, 'string');
  assert.equal(date.format, 'date');
});

test('the shared playground retains scopes when starting a new thread', () => {
  const output = execFileSync(process.execPath, ['examples/typescript/playground.mjs', '--shared', 'shortage'], {
    cwd: new URL('../', import.meta.url),
    encoding: 'utf8',
    input: 'red\n/new\nblue\n/exit\n',
    env: {},
  });
  assert.match(output, /"missing":8.*New conversation.*"missing":12/s);
});

for (const entry of ['auth', 'mcp', 'core/ai-sdk']) {
  test(entry + ' loads independently of the Agent runtime', () => {
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
        import { registerHooks } from 'node:module';
        const root = import.meta.resolve('@agent-inside/core');
        registerHooks({
          load(url, context, next) {
            if (url === root || url.endsWith('/agent/create.js')) throw Error(url);
            if (process.argv[1] === 'auth' && url.endsWith('/embedded.js')) throw Error(url);
            return next(url, context);
          },
        });
        await import('@agent-inside/' + process.argv[1]);
      `,
      entry,
    ]);
  });
}
