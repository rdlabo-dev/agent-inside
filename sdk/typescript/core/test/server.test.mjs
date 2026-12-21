import { ToolKind, createAgent } from '@agent-inside/core';
import { sdkOptions } from '../../../../test/model-fixture.mjs';
import { lookup } from '../../../../examples/typescript/support/inventory.mjs';
import { handleAgent, handleInventory, inventoryAgent } from '../../../../examples/typescript/server.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';

import { tool } from '@agent-inside/core';
import { createAgentClient } from '@agent-inside/core/client';
import { formatStock, localProvider, skuProvider } from '../../../../examples/typescript/support/local-provider.mjs';

function post(body = { message: 'red' }) {
  return new Request('https://example.test/', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
function session(user, count, usedTokens = 0) {
  return {
    context: { inventory: { count: async () => count }, secret: 'do-not-publish' },
    limits: { tokenBudget: 10000 - usedTokens },
  };
}
function server(options = {}) {
  const stock = tool({ ...lookup, enabled: ctx => ctx.canReadStock !== false });
  return createAgent({ ...sdkOptions(localProvider), tools: { stock }, ...options });
}

test('the HTTP adapter rejects invalid and cancelled requests before dispatch', async () => {
  const endpoint = 'https://example.test/chat';
  const events = [];
  const agent = server();
  const observe = { onEvent: event => events.push(event) };
  for (const send of [
    async request => (await agent.run(request, observe)).toResponse(),
    request => agent.runStreamed(request, observe).toResponse(),
  ]) {
    const method = await send(new Request(endpoint));
    assert.equal(method.status, 405);
    assert.equal(method.headers.get('Allow'), 'POST');
    assert.equal((await send(new Request(endpoint, { method: 'POST', body: 'text' }))).status, 415);
    assert.equal((await send(post({ message: '  ' }))).status, 400);
    assert.equal((await send(post({ message: 'red', principal: 'other' }))).status, 400);
    assert.equal((await send(new Request(post(), { signal: AbortSignal.abort() }))).status, 499);
  }
  assert.deepEqual(events, []);
});

test('parallel requests isolate tools, storage and spending even when callbacks interleave', async () => {
  const rows = new Map();
  const conversations = {
    async load(key) {
      return rows.get(key);
    },
    async save(key, state) {
      rows.set(key, state);
    },
  };
  const assistant = server({ storage: conversations });
  let release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  let started;
  const entered = new Promise(resolve => {
    started = resolve;
  });
  const alice = session('alice', 12, 200);
  alice.context.inventory.count = async () => {
    started();
    await pending;
    return 12;
  };
  const first = handleAgent(assistant, post(), alice);
  await entered;
  const [second, exhausted] = await Promise.all([
    handleAgent(assistant, post(), session('bob', 30, 500)),
    handleAgent(assistant, post(), session('charlie', 45, 10000)),
  ]);
  release();
  const a = await first;
  const [aBody, bBody] = await Promise.all([a.json(), second.json()]);
  assert.equal(aBody.data.text, 'red: 12 bottles');
  assert.equal(bBody.data.text, 'red: 30 bottles');
  assert.deepEqual([aBody.meta.usage.totalTokens, bBody.meta.usage.totalTokens], [16, 16]);
  assert.equal(exhausted.status, 429);
  assert.equal((await exhausted.json()).code, 'budget_exceeded');
  assert.notEqual(a.headers.get('X-Thread-Id'), second.headers.get('X-Thread-Id'));
  assert.equal(rows.size, 2);
  assert.doesNotMatch(JSON.stringify([...rows.values()]), /do-not-publish|alice|bob/);
  const again = await handleAgent(assistant, post(), {
    ...session('alice', 21),
    threadId: a.headers.get('X-Thread-Id'),
  });
  const next = await again.json();
  assert.equal(next.data.text, 'red: 21 bottles');
});

test('request data is host-only and cannot override fixed settings or supply legacy scope', async () => {
  const trusted = session('a', 1);
  const assistant = server();
  for (const key of ['scope', 'context', 'threadId', 'limitTokens', 'budget']) {
    const response = await handleAgent(assistant, post({ message: 'red', [key]: 'fake' }), trusted);
    assert.equal(response.status, 400);
    assert.equal(response.headers.has('X-Thread-Id'), false);
  }
  await assert.rejects(handleAgent(assistant, post(), { scope: ['removed'] }), /scope/);
  await assert.rejects(handleAgent(assistant, post(), { context: null }), /context/);
  await assert.rejects(handleAgent(assistant, post(), { ...trusted, state: {} }), /conversation/);
  assert.throws(() => server({ context: {} }), /context/);
  assert.throws(() => server({ limitTokens: 1 }), /limitTokens/);
});

test('a permission snapshot partitions history independently of the token limit', async () => {
  const assistant = server();
  const user = session('alice', 12);
  const first = handleAgent(assistant, post(), user);
  const response = await first;
  assert.equal(response.status, 200);
  const threadId = response.headers.get('X-Thread-Id');
  const same = await handleAgent(assistant, post(), { ...user, threadId });
  assert.equal(same.status, 200);
  const denied = await handleAgent(assistant, post(), {
    ...user,
    threadId,
    context: { ...user.context, canReadStock: false },
  });
  assert.equal(denied.status, 404);
  assert.equal((await handleAgent(assistant, post(), { ...user, threadId })).status, 200);
  assert.equal(
    (
      await handleAgent(assistant, post(), {
        ...user,
        context: { ...user.context, canReadStock: false },
        limits: { tokenBudget: 0 },
      })
    ).status,
    429,
  );
  for (const invalid of [['typo'], null, 'stock', undefined, ['__proto__'], Array(1)]) {
    await assert.rejects(handleAgent(assistant, post(), { ...user, allowedTools: invalid }), /allowedTools/);
  }
  assert.equal(
    (
      await handleAgent(assistant, post({ message: 'red', canReadStock: true }), {
        ...user,
      })
    ).status,
    400,
  );
});

test('denied reads and raw SDK tools stay out of routing, generation and dispatch', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  const emitted = [];
  let calls = 0;
  const model = new MockLanguageModelV4({
    async doGenerate({ tools }) {
      emitted.push(tools?.map(t => t.name) ?? []);
      const name = emitted.length === 1 ? 'secretRead' : 'secretAction';
      return {
        content: [{ type: 'tool-call', toolCallId: crypto.randomUUID(), toolName: name, input: '{}' }],
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
  const decisions = [];
  const provider = {
    models: { routine: model, reasoning: model, advanced: model },
    async decide(input) {
      decisions.push(input.questions);
      return localProvider.decide(input);
    },
  };
  const options = { description: 'Hidden service', inputSchema: z.object({}), execute: () => ++calls };
  const assistant = createAgent({
    ...sdkOptions(provider),
    tools: {
      secretRead: tool({ ...options, enabled: false, kind: ToolKind.Read }),
      secretAction: tool({
        ...options,
        enabled: false,
        kind: ToolKind.Action,
        preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
      }),
      stock: tool({ ...options, kind: ToolKind.Read, description: 'Available stock' }),
    },
  });
  const response = await handleAgent(assistant, post(), { ...session('a', 12) });
  assert.ok(!response.ok);
  assert.ok(emitted.length >= 1);
  assert.deepEqual(emitted[0], ['stock']);
  assert.doesNotMatch(JSON.stringify([decisions, emitted]), /secretRead|secretAction|Hidden service/);
  assert.equal(calls, 0);
});

test('the HTTP example queues a follow-up during SSE and isolates changed grants', async () => {
  const provider = skuProvider('stock', formatStock);
  const agent = inventoryAgent(sdkOptions(provider));
  const user = { tenantId: 'shop', userId: 'alice', inventory: { count: () => 12 }, canReadStock: true };
  const session = {};
  function streamRequest() {
    const request = post();
    request.headers.set('Accept', 'text/event-stream');
    return request;
  }
  const first = await handleInventory(agent, streamRequest(), user, session);
  const { threadId } = session;
  assert.ok(threadId);
  assert.equal((await first.json()).data.text, 'red: 12 bottles');

  const stock = Promise.withResolvers();
  user.inventory.count = sku => (sku === 'red' ? stock.promise : 8);
  const streamed = await handleInventory(agent, streamRequest(), user, session);
  assert.match(streamed.headers.get('content-type'), /text\/event-stream/);
  const request = post({ message: 'blue' });
  const followUp = handleInventory(agent, request, user, session);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(request.bodyUsed, false);
  stock.resolve(10);
  assert.match(await streamed.text(), /red: 10 bottles/);
  assert.equal(session.threadId, threadId);

  const next = await (await followUp).json();
  assert.equal(next.meta.threadId, threadId);
  assert.equal(next.data.text, 'blue: 8 bottles');
  assert.match(JSON.stringify(provider.model.doGenerateCalls.at(-1).prompt), /red: 10 bottles/);
  const denied = await handleInventory(agent, post(), { ...user, canReadStock: false }, session);
  assert.equal(denied.status, 404);
  assert.equal(session.threadId, undefined);
});

test('revoking stock access while a follow-up waits behind SSE prevents the lookup', async () => {
  const agent = inventoryAgent(sdkOptions(localProvider));
  const stock = Promise.withResolvers();
  const user = { tenantId: 'shop', userId: 'alice', inventory: { count: () => 12 }, canReadStock: true };
  const session = {};
  await handleInventory(agent, post(), user, session);
  const request = post();
  request.headers.set('Accept', 'text/event-stream');
  user.inventory.count = () => stock.promise;
  const stream = await handleInventory(agent, request, user, session);

  let reads = 0;
  const waiting = { ...user, inventory: { count: () => ++reads } };
  const followUp = handleInventory(agent, post(), waiting, session);
  await new Promise(resolve => setImmediate(resolve));
  waiting.canReadStock = false;
  stock.resolve(10);
  assert.match(await stream.text(), /red: 10 bottles/);
  assert.equal((await followUp).status, 404);
  assert.equal(reads, 0);
  assert.equal(session.threadId, undefined);
});

test('a lost session ID from an older SSE response requires an explicit new request', async () => {
  const agent = inventoryAgent(sdkOptions(localProvider));
  const user = { tenantId: 'shop', userId: 'alice', inventory: { count: () => 12 }, canReadStock: true };
  const session = { owner: JSON.stringify([user.tenantId, user.userId]), threadId: null };
  assert.equal((await handleInventory(agent, post(), user, session)).status, 404);
  assert.equal(session.threadId, undefined);
  assert.equal((await handleInventory(agent, post(), user, session)).status, 200);
  assert.ok(session.threadId);
});

test('the HTTP example enforces per-request limits and clears an invalid stored ID', async () => {
  let calls = 0;
  const agent = inventoryAgent(
    sdkOptions({
      ...localProvider,
      decide(input) {
        calls++;
        return localProvider.decide(input);
      },
    }),
  );
  const session = { threadId: 'bad' };
  const user = {
    tenantId: 'shop',
    userId: 'alice',
    inventory: { count: () => 12 },
    canReadStock: true,
    limits: { tokenBudget: 0 },
  };
  assert.equal((await handleInventory(agent, post(), user, session)).status, 404);
  assert.equal(session.threadId, undefined);
  const denied = await handleInventory(agent, post(), user, session);
  assert.equal(denied.status, 429);
  const hidden = Object.defineProperty({}, 'maxTokens', { value: 0 });
  await assert.rejects(handleInventory(agent, post(), { ...user, limits: hidden }, session), /maxTokens/);
  await assert.rejects(handleAgent(agent, post(), Object.create({ maxTokens: 0 })), /plain request options/);
  await assert.rejects(handleAgent(agent, post(), { budget: { limitTokens: 100, maxTokens: 0 } }), /budget/);
  assert.equal(calls, 0);
  await assert.rejects(handleAgent(agent, post(), { maxTokens: 0 }), /Unsupported request option/);
  await assert.rejects(handleAgent(agent, post(), { limits: [] }), /plain limits/);
  await assert.rejects(handleAgent(agent, post(), { limits: { misspelled: 1 } }), /misspelled/);
});

test('the first concurrent turns of a session share one thread and a failed request releases the queue', async () => {
  const agent = inventoryAgent(sdkOptions(localProvider));
  const user = { tenantId: 'shop', userId: 'alice', inventory: { count: () => 12 }, canReadStock: true };
  const chat = {};
  const failed = handleInventory(agent, post(), { ...user, limits: [] }, chat);
  const first = handleInventory(agent, post(), user, chat);
  const second = handleInventory(agent, post({ message: 'blue' }), user, chat);
  await assert.rejects(failed);
  const responses = await Promise.all([first, second]);
  assert.ok(chat.threadId);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Thread-Id'), chat.threadId);
  }
});
test('preflight failures complete the iterator without starting a metered run', async () => {
  const observed = [];
  const agent = server();
  for (const runner of [agent, agent.thread()]) {
    const { events, result } = runner.runStreamed(' ', { onEvent: event => observed.push(event) });
    const emitted = [];
    for await (const event of events) emitted.push(event.type);
    assert.deepEqual(emitted, ['run.completed']);
    assert.equal((await result).usage.totalTokens, 0);
  }
  assert.deepEqual(observed, []);
});

test('invalid thread IDs and attempts to redirect single turns fail before storage or inference', async () => {
  const agent = server();
  assert.throws(() => agent.thread({ id: 'bad' }), TypeError);
  assert.equal((await agent.handle(post(), { threadId: 'bad' })).status, 404);
  for (const threadId of [crypto.randomUUID(), undefined]) {
    await assert.rejects(agent.run('red', { threadId }), TypeError);
    await assert.rejects(agent.runStreamed('red', Object.create({ threadId })).result, TypeError);
  }
});

test('queued turns capture the ceiling at admission', async () => {
  const agent = inventoryAgent(sdkOptions(localProvider));
  const user = { tenantId: 'shop', userId: 'alice', inventory: { count: () => 12 }, canReadStock: true };
  const chat = {};
  const first = handleInventory(agent, post(), user, chat);
  const limited = { ...user, limits: { tokenBudget: 0 } };
  const second = handleInventory(agent, post(), limited, chat);
  limited.limits.tokenBudget = 100;
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 429);
});

test('HTTP translates unsupported attachments and preserves unrelated host errors', async () => {
  const agent = createAgent({ ...sdkOptions(localProvider) });
  const client = createAgentClient({
    endpoint: 'https://example.test/chat',
    fetch: async (url, init) => (await agent.run(new Request(url, init))).toResponse(),
  });
  await assert.rejects(client.send({ content: [{ type: 'image', mediaType: 'image/png', data: Uint8Array.of(1) }] }), {
    status: 415,
    code: 'unsupported_media_type',
  });
  await assert.rejects(
    agent.run(post(), {
      get context() {
        throw new Error('host');
      },
    }),
    /host/,
  );
});
