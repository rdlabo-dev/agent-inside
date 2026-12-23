import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';

let n = 4,
  writes = [];
const rows = new Map();
const storage = {
  withLock: (_, work) => work(),
  load: key => rows.get(key),
  save(key, value) {
    rows.set(key, value);
    if (JSON.parse(value).action?.state === 'claimed') n = 5;
  },
};
let available = 3;
const change = tool({
  id: 'booking.update',
  description: 'Reserve seats',
  inputSchema: z.object({ guests: z.int().default(() => n) }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview({ guests }) {
    if (guests > available) throw new Error('Not enough seats');
    return { revision: '1', summary: 'Seats?', changes: { guests }, warnings: ['Non-refundable'] };
  },
  execute({ guests }, { context }) {
    writes.push(guests);
    context?.abort();
    return { status: 'completed', text: 'Reserved ' + guests };
  },
});
const model = {
  async doGenerate({ tools }) {
    return {
      content: tools ? [{ type: 'tool-call', toolName: 'change', input: '{}' }] : [{ type: 'text', text: 'accept' }],
    };
  },
};
// Reads run immediately. The caller gets the original failure without a model retry.
{
  const failure = new Error('Service unavailable');
  let attempts = 0;
  const read = tool({
    description: 'Check seats',
    inputSchema: z.object({}),
    outputSchema: z.number(),
    execute() {
      attempts++;
      throw failure;
    },
  });
  const reader = createAgent({ model, tools: { change: read } });
  await assert.rejects(reader.run('Check seats'), error => error === failure);
  assert.equal(attempts, 1);
}

const options = { model, tools: { change }, storage, version: '1' };
const agent = createAgent(options);
const thread = agent.thread();
// Neither reviewer acceptance nor a human decision can override a failed business check.
await assert.rejects(thread.run('Reserve four'), /Not enough seats/);
assert.equal(rows.size, 0);
available = 4;
const start = Date.now();
const { expiresAt, changes, actionId } = await thread.run('Reserve four', { approvalTimeoutMs: 120_000 });
assert.ok(expiresAt >= start + 120_000 && expiresAt <= Date.now() + 120_000);
assert.equal(changes.guests, 4);
const decision = { actionId, approved: true };
available = 3;
await assert.rejects(thread.resume(decision), /Not enough seats/);
assert.deepEqual(writes, []);
assert.equal((await thread.restore()).actionId, actionId);
available = 5;
await thread.resume(decision);
assert.deepEqual(writes, [4]);
const reopened = agent.thread({ id: thread.id });
assert.equal((await reopened.restore()).actionStatus, 'completed');
assert.equal((await reopened.restore()).actionStatus, 'completed');
assert.equal(
  (
    await createAgent({ ...options, version: '2' })
      .thread({ id: thread.id })
      .restore()
  ).finishReason,
  'thread_conflict',
);
assert.deepEqual(writes, [4]);

// Only a trusted application can supply context or a budget.
async function post(body, controls = {}, stream = false, target = agent) {
  return target.handle(
    new Request('https://booking.example/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(body),
    }),
    controls,
  );
}
assert.equal((await post({ question: 'change' }, { ephemeral: { screen: 'a'.repeat(16384) } })).status, 429);
// A host may reuse a run options object. HTTP must not forward private attachments or draft schemas.
let generated;
const chat = createAgent({
  model: {
    async doGenerate(request) {
      generated = request;
      return { content: [{ type: 'text', text: 'hello' }] };
    },
  },
});
const shared = {
  tokenBudget: 10,
  files: [{ mediaType: 'image/png', data: new Uint8Array([1]) }],
  output: z.object({ id: z.string() }),
};
const reply = await post({ question: 'Hello' }, shared, false, chat);
assert.ok(
  !generated.prompt.some(
    message => Array.isArray(message.content) && message.content.some(part => part.type === 'file'),
  ),
);
assert.equal(generated.responseFormat, undefined);
assert.equal((await reply.json()).text, 'hello');

const blocked = await post({ question: 'change' }, { tokenBudget: 0 });
assert.equal(blocked.status, 429);
const denied = await blocked.json();
assert.ok(!('threadId' in denied));
assert.equal(denied.limitReason, 'token_budget');
const oversized = await post({ question: 'change' }, { instructions: 'x'.repeat(65000) }, true);
assert.match(await oversized.text(), /"limitReason":"request_size"/);
assert.equal((await post({ question: 'Reserve five', approvalTimeoutMs: 1 })).status, 400);
const offeredAt = Date.now();
const offer = await (await post({ question: 'Reserve five' }, { approvalTimeoutMs: 60_000 })).json();
assert.ok(offer.expiresAt >= offeredAt + 60_000 && offer.expiresAt <= Date.now() + 60_000);
const id = offer.threadId;
const resume = { threadId: id, actionId: offer.actionId, approved: true };
const forms = createAgent({ tools: options.tools, storage, version: '1' });
for (const body of [{ question: 'No model' }, { threadId: id, question: 'No model' }]) {
  assert.equal((await post(body, {}, false, forms)).status, 409);
  assert.match(await (await post(body, {}, true, forms)).text(), /thread_conflict/);
}
assert.match(await (await post({ threadId: id, restore: true }, {}, true, forms)).text(), /pending/);
const restored = await (await post({ threadId: id, restore: true }, {}, false, forms)).json();
for (const key of ['toolId', 'summary', 'changes', 'warnings', 'expiresAt'])
  assert.deepEqual(restored[key], offer[key]);
assert.equal(restored.actionId, offer.actionId);
assert.equal(offer.finishReason, 'pending');
assert.equal(offer.toolId, 'booking.update');
assert.deepEqual(offer.warnings, ['Non-refundable']);
assert.ok(offer.actionId && !('interrupt' in offer || 'preview' in offer || 'revision' in offer));
await assert.rejects(agent.run({ approve: offer.actionId }, { prior: [] }), TypeError);
assert.deepEqual(writes, [4]);
const scoped = createAgent({ tools: options.tools, version: '1' });
const committed = await (await post({ approve: offer.actionId }, { storage }, false, scoped)).json();
assert.equal(committed.text, 'Reserved 5');
assert.ok(!('actionId' in committed));
const replayStream = await post({ threadId: id, restore: true }, {}, true);
assert.ok((await replayStream.text()).includes(offer.actionId));
assert.equal((await (await post({ threadId: id, restore: true })).json()).text, 'Reserved 5');
assert.equal((await post({ ...resume, approved: false })).status, 409);
assert.deepEqual(writes, [4, 5]);
const stream = await post({ question: 'Reserve four' }, {}, true);
assert.match(await stream.text(), /event: progress.*generate.*review.*event: result.*pending/s);
const gate = Promise.withResolvers();
const waiting = createAgent({
  model: {
    doGenerate({ abortSignal }) {
      return new Promise((_, reject) =>
        abortSignal.addEventListener('abort', () => {
          gate.resolve();
          reject(abortSignal.reason);
        }),
      );
    },
  },
});
const response = await post({ question: 'Wait' }, {}, true, waiting);
const reader = response.body.getReader();
await reader.read();
await reader.cancel();
await gate.promise;

const script = ['Changed to four.', 'intent', 'How many guests?', 'accept'];
const guarded = createAgent({
  ...options,
  model: {
    async doGenerate() {
      return {
        content: [{ type: 'text', text: script.shift() }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  },
});
const answer = await guarded.run('What would four cost?');
assert.equal(answer.text, 'How many guests?');
assert.equal(answer.totalTokens, 12);
assert.deepEqual(writes, [4, 5]);

// A read has the same inference cost when an unrelated action is available.
for (const enabled of [false, true]) {
  const history = [];
  const signal = new AbortController().signal;
  const lookup = tool({
    description: 'Seats',
    inputSchema: z.object({}),
    outputSchema: z.number(),
    execute(_, options) {
      assert.equal(options.signal, signal);
      return 4;
    },
  });
  const a = createAgent({
    ...options,
    tools: enabled ? { lookup, change } : { lookup },
    model: {
      async doGenerate({ tools }) {
        history.push(tools ? 'generate' : 'review');
        const part =
          history.length === 1
            ? { type: 'tool-call', toolName: 'lookup', input: '{}' }
            : { type: 'text', text: tools ? '4' : 'accept' };
        return { content: [part], usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } };
      },
    },
  });
  const result = await a.run('How many seats?', { tokenBudget: 6, signal });
  assert.equal(result.text, '4');
  assert.equal(result.totalTokens, 6);
  assert.deepEqual(history, ['generate', 'review', 'generate']);
}

// A disconnected client cannot authorize a queued write. Once dispatched,
// preserve the receipt even if the client is gone.
for (const during of ['load', 'claim', 'execute']) {
  const controller = new AbortController();
  const offer = await (await post({ question: 'Reserve five' })).json();
  const target = createAgent({
    ...options,
    storage: {
      ...storage,
      load(key) {
        if (during === 'load') controller.abort();
        return storage.load(key);
      },
      save(key, value) {
        storage.save(key, value);
        if (during === 'claim' && JSON.parse(value).action?.state === 'claimed') controller.abort();
      },
    },
  });
  const before = writes.length;
  const request = new Request('https://booking.example/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: controller.signal,
    body: JSON.stringify({
      threadId: offer.threadId,
      actionId: offer.actionId,
      approved: true,
    }),
  });
  const response = target.handle(request, { context: during === 'execute' ? controller : undefined });
  if (during === 'load') await assert.rejects(response, { name: 'AbortError' });
  else await response;
  const state = await agent.thread({ id: offer.threadId }).restore();
  assert.equal(writes.length - before, during === 'execute' ? 1 : 0);
  if (during === 'load') {
    assert.equal(state.finishReason, 'pending');
    assert.equal(state.actionId, offer.actionId);
    assert.deepEqual(state.changes, offer.changes);
  } else assert.equal(state.actionStatus, during === 'claim' ? 'not_executed' : 'completed');
}

// A lost reply must reach the app. Restoring or clicking again cannot dispatch another write.
{
  let attempts = 0;
  const recovery = createAgent({
    ...options,
    tools: {
      change: tool({
        id: 'booking.update',
        description: 'Reserve seats',
        inputSchema: z.object({}),
        outputSchema: z.object({ status: z.literal('completed') }),
        preview: () => ({ revision: '1', summary: 'Reserve?', changes: { guests: 4 } }),
        execute() {
          attempts++;
          throw new Error('Lost reply');
        },
      }),
    },
  }).thread();
  const { actionId: lostId } = await recovery.run('Reserve four');
  await assert.rejects(recovery.resume({ actionId: lostId, approved: true }), /Lost reply/);
  const result = await recovery.restore();
  assert.equal(result.finishReason, 'outcome_unknown');
  assert.equal(result.actionStatus, undefined);
  assert.equal((await recovery.resume({ actionId: lostId, approved: true })).finishReason, 'thread_conflict');
  assert.ok(!rows.get(recovery.id).includes('Lost reply'));
  assert.equal(attempts, 1);
}

// A stale JavaScript callback must not dispatch a write with an undefined revision.
{
  let attempts = 0;
  const legacy = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    inputSchema: z.object({}),
    outputSchema: z.string(),
    preview: () => ({ revision: 'v1', summary: 'Reserve?', changes: { guests: 4 } }),
    execute(_, { expectedVersion }) {
      attempts++;
      return String(expectedVersion);
    },
  });
  const warnings = [];
  const logger = { ...console, debug() {}, info() {}, error() {}, warn: entry => warnings.push(entry) };
  const session = createAgent({ ...options, logger, tools: { change: legacy } }).thread();
  const { actionId } = await session.run('Reserve four');
  await assert.rejects(session.resume({ actionId, approved: true }), /revision/);
  assert.equal((await session.restore()).finishReason, 'outcome_unknown');
  assert.deepEqual(
    warnings.map(e => [e.operation, e.finishReason]),
    [['restore', 'outcome_unknown']],
  );
  assert.equal(attempts, 0);
}

// A target bound by the app need not be a model argument. Candidates alone do not bind it.
for (const selected of [true, false]) {
  const ephemeral = selected ? { selected: 'A' } : { candidates: ['A', 'B'] };
  let proposed = false;
  let checked = false;
  let previews = 0;
  const session = createAgent({
    ...options,
    tools: {
      change: tool({
        id: 'booking.update',
        description: 'Reserve the selected seat',
        inputSchema: z.strictObject({}),
        outputSchema: z.string(),
        preview() {
          previews++;
          return { revision: '1', summary: 'Reserve A?', changes: { seat: 'A' } };
        },
        execute: () => assert.fail('Human approval is still required'),
      }),
    },
    model: {
      async doGenerate() {
        if (proposed) return { content: [{ type: 'text', text: 'Which seat?' }] };
        proposed = true;
        return { content: [{ type: 'tool-call', toolName: 'change', input: '{}' }] };
      },
    },
    reviewer: {
      async doGenerate({ prompt }) {
        const { proposal, question } = JSON.parse(prompt[1].content[0].text);
        if (proposal.name) {
          checked = true;
          assert.deepEqual(proposal.args, {});
          assert.ok(question.includes(JSON.stringify(ephemeral)));
          assert.match(prompt[0].content, /approval/i);
          assert.match(prompt[0].content, /candidates/i);
          if (!selected) return { content: [{ type: 'text', text: 'intent' }] };
        }
        return { content: [{ type: 'text', text: 'accept' }] };
      },
    },
  });
  const result = await session.run('Reserve it', { ephemeral });
  assert.ok(checked);
  assert.equal(previews, selected ? 1 : 0);
  assert.equal(result.finishReason, selected ? 'pending' : 'completed');
}

{
  const controller = new AbortController();
  const target = createAgent({
    model: {
      async doGenerate() {
        controller.abort();
        throw controller.signal.reason;
      },
    },
  });
  const request = () =>
    new Request('https://booking.example/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'hello' }),
      signal: controller.signal,
    });
  await assert.rejects(target.handle(request()), { name: 'AbortError' });
  await assert.rejects(target.handle(request()), { name: 'AbortError' });
  let calls = 0;
  const invalid = createAgent({
    model: {
      async doGenerate() {
        calls++;
        throw new Error('provider');
      },
    },
  });
  await assert.rejects(invalid.run('hello', { output: z.string() }), /object output/);
  assert.equal(calls, 0);
  assert.equal((await post({ question: 'hello' }, {}, false, invalid)).status, 500);
}

// The previous SDK stored a bare UUID as the pending action ID.
{
  const old = await agent.run('Reserve five');
  const row = JSON.parse(rows.get(old.threadId));
  const legacyId = crypto.randomUUID();
  row.action.id = legacyId;
  rows.set(old.threadId, JSON.stringify(row));
  const before = writes.length;
  assert.equal((await agent.restore(old.threadId)).actionId, legacyId);
  await assert.rejects(agent.run({ approve: legacyId }), TypeError);
  assert.equal((await post({ approve: legacyId })).status, 400);
  assert.equal((await post({ ...resume, threadId: old.threadId })).status, 400);
  assert.equal((await post({ ...resume, actionId: legacyId })).status, 409);
  assert.equal(writes.length, before);
  const pair = { threadId: old.threadId, actionId: legacyId, approved: true };
  assert.equal((await (await post(pair)).json()).actionStatus, 'completed');
  assert.equal((await agent.restore(old.threadId)).actionId, legacyId);
  assert.equal(writes.length, before + 1);
}
