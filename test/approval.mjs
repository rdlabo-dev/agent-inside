import { capture } from './turn.mjs';
import assert from 'node:assert/strict';
import { createAgent, tool, VersionConflictError } from '@agent-inside/core';
import { z } from 'zod';

let n = 4,
  writes = [];
const rows = new Map();
const storage = {
  load: key => rows.get(key),
  save(key, thread) {
    const { version } = thread;
    if ((rows.get(key)?.version ?? 0) !== version) return false;
    rows.set(key, {
      ...thread,
      version: version + 1,
    });
    if (JSON.parse(thread.state).action?.state === 'claimed') n = 5;
    return true;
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
  async doGenerate() {
    return { content: [{ type: 'tool-call', toolName: 'change', input: '{}' }] };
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

const options = { model, tools: { change }, version: '1' };
// A malformed usage report must not authorize even the first immediate write.
for (const usage of [
  { inputTokens: { total: -1 }, outputTokens: { total: 2 }, raw: { total_tokens: 4 } },
  { inputTokens: { total: 2 }, outputTokens: { total: 2 }, raw: { total_tokens: -1 } },
]) {
  const invalid = createAgent({
    ...options,
    model: { doGenerate: async () => ({ ...(await model.doGenerate()), usage }) },
  });
  await assert.rejects(invalid.run('Reserve four', { storage, preview: false, tokenBudget: 10 }), {
    reason: 'limit',
    limitReason: 'token_budget',
  });
  assert.equal(rows.size, 0);
  assert.deepEqual(writes, []);
}
const agent = createAgent({ ...options, limits: { maxSteps: 1 } });

// A model proposal and a human decision must both respect business checks.
await assert.rejects(change({ guests: 4 }, { storage }), /Not enough seats/);
await assert.rejects(agent.run('Reserve four', { storage }), /Not enough seats/);
assert.equal(rows.size, 0);
assert.deepEqual(writes, []);
available = 4;
const start = Date.now();
const { expiresAt, changes, actionId, threadId } = await agent.run('Reserve four', {
  storage,
  approvalTimeoutMs: 120_000,
});
assert.ok(expiresAt >= start + 120_000 && expiresAt <= Date.now() + 120_000);
assert.equal(changes.guests, 4);
const decision = { actionId, action: 'approve' };
await assert.rejects(agent.run(decision, { storage }), TypeError);
await assert.rejects(agent.run({ ...decision, threadId, storage }), TypeError);
await assert.rejects(agent.run('Four', { ...decision, storage }), TypeError);
await assert.rejects(agent.run({ ...decision, reject: actionId, storage }), TypeError);
available = 3;
await assert.rejects(agent.run({ ...decision, storage }), /Not enough seats/);
assert.deepEqual(writes, []);
const pending = await agent.restore(threadId, { storage });
assert.equal(pending.actionId, actionId);
assert.deepEqual(pending.history, [{ role: 'user', content: 'Reserve four' }]);
available = 5;
await agent.run({ ...decision, storage });
assert.deepEqual(writes, [4]);
const reopened = createAgent(options);
const receipt = await reopened.restore(threadId, { storage });
assert.equal(receipt.status, 'executed');
assert.deepEqual(receipt.history, [
  { role: 'user', content: 'Reserve four' },
  { role: 'assistant', content: 'Reserved 4' },
]);
assert.deepEqual(await reopened.restore(threadId, { storage }), receipt);
await assert.rejects(createAgent({ ...options, version: '2' }).restore(threadId, { storage }), Error);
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
    { storage, ...controls },
  );
}
assert.equal((await post({ question: 'change' }, { ephemeral: { screen: 'a'.repeat(16384) } })).status, 422);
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
for (const key of ['actionId', 'action', 'approve', 'reject']) {
  const mixed = Object.assign(Object.create({ [key]: actionId }), { storage });
  await assert.rejects(chat.run('Hello', mixed), TypeError);
}
assert.equal(generated, undefined);
const pythonOptions = [{ token_budget: 0 }, { thread_id: threadId }];
for (const invalid of pythonOptions) await assert.rejects(chat.run('Hello', invalid), TypeError);
for (const invalid of [...pythonOptions, { approvalTimeout: 1 }])
  await assert.rejects(post({ question: 'Hello' }, invalid, false, chat), TypeError);
await assert.rejects(agent.restore(threadId, { storage, preview: false }), TypeError);
const unsupported = { threadId: crypto.randomUUID(), restore: true };
const unavailable = await post(unsupported, {}, false, chat);
assert.equal(unavailable.status, 409);
assert.deepEqual(await unavailable.json(), { error: 'thread_conflict' });
assert.match(await (await post(unsupported, {}, true, chat)).text(), /event: error.*thread_conflict/s);
assert.equal(generated, undefined);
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
const plain = await reply.json();
assert.equal(plain.output, 'hello');
assert.ok(!('history' in plain));
const restoreChat = { threadId: plain.threadId, restore: true };
const savedChat = await (await post(restoreChat, {}, false, chat)).json();
assert.deepEqual(savedChat, {
  ...plain,
  history: [
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: 'hello' },
  ],
});
const streamChat = await (await post(restoreChat, {}, true, chat)).text();
assert.deepEqual(JSON.parse(streamChat.split('data: ')[1]), savedChat);

let missingAttempts = 0;
const missing = createAgent({
  ...options,
  limits: { maxSteps: 2 },
  model: {
    async doGenerate() {
      missingAttempts++;
      return { content: [{ type: 'tool-call', toolName: 'missing', input: '{}' }] };
    },
  },
});
const exhausted = await post({ question: 'Unavailable' }, { storage }, false, missing);
assert.equal(missingAttempts, 2);
assert.equal(exhausted.status, 422);
assert.deepEqual(await exhausted.json(), { error: 'max_steps' });
const stoppedStream = await post({ question: 'Unavailable' }, { storage }, true, missing);
assert.equal(stoppedStream.status, 200);
assert.match(await stoppedStream.text(), /event: error.*"error":"max_steps"/s);
assert.equal(missingAttempts, 4);
const blocked = await post({ question: 'change' }, { tokenBudget: 0 });
assert.equal(blocked.status, 422);
const denied = await blocked.json();
assert.ok(!('threadId' in denied));
assert.deepEqual(denied, { error: 'limit', limitReason: 'token_budget' });
const oversized = await post({ question: 'change' }, { instructions: 'x'.repeat(65000) }, true);
assert.match(await oversized.text(), /event: error.*"limitReason":"request_size"/s);
assert.equal((await post({ question: 'Reserve five', approvalTimeoutMs: 1 })).status, 400);
assert.equal((await post({ question: 'Reserve five', maxSteps: 10 })).status, 400);
const newThreadId = crypto.randomUUID();
for (const invalid of [
  { question: 'Reserve five', limits: { maxSteps: 10 } },
  { question: 'Reserve five', newThreadId: 'invalid' },
  { question: 'Reserve five', newThreadId, threadId },
  { restore: true, newThreadId },
  { ...decision, newThreadId },
])
  assert.equal((await post(invalid, {}, true)).status, 400);
const offeredAt = Date.now();
const initial = { question: 'Reserve five', newThreadId };
const offer = await (await post(initial, { approvalTimeoutMs: 60_000 })).json();
assert.equal(offer.threadId, newThreadId);
assert.equal((await post(initial)).status, 409);
assert.match(await (await post(initial, {}, true)).text(), /event: error.*thread_conflict/s);
const streamId = crypto.randomUUID();
const firstStream = await (await post({ ...initial, newThreadId: streamId }, {}, true)).text();
assert.ok(firstStream.includes(streamId));
assert.equal((await reopened.restore(streamId, { storage })).status, 'pending');
assert.ok(offer.expiresAt >= offeredAt + 60_000 && offer.expiresAt <= Date.now() + 60_000);
const id = offer.threadId;
assert.equal((await post({ threadId: id, actionId: offer.actionId, approved: true })).status, 400);
assert.match(await (await post({ threadId: id, restore: true }, {}, true, reopened)).text(), /pending/);
const restored = await (await post({ threadId: id, restore: true }, {}, false, reopened)).json();
for (const key of ['toolId', 'summary', 'changes', 'warnings', 'expiresAt'])
  assert.deepEqual(restored[key], offer[key]);
assert.equal(restored.actionId, offer.actionId);
assert.deepEqual(restored.history, [{ role: 'user', content: 'Reserve five' }]);
assert.ok(!('revision' in restored || 'history' in offer));
assert.ok(!('usage' in offer || 'usage' in restored));
assert.equal(offer.status, 'pending');
assert.equal(offer.toolId, 'booking.update');
assert.deepEqual(offer.warnings, ['Non-refundable']);
assert.ok(offer.actionId && !('interrupt' in offer || 'preview' in offer || 'revision' in offer));
await assert.rejects(agent.run({ actionId: offer.actionId, action: 'approve', history: [] }), TypeError);
assert.deepEqual(writes, [4]);
const scoped = createAgent(options);
for (const invalid of [
  { approve: offer.actionId },
  { actionId: offer.actionId },
  { actionId: offer.actionId, action: 'approved' },
  { actionId: offer.actionId, action: 'reject', approved: true },
])
  assert.equal((await post(invalid)).status, 400);
const committed = await (
  await post({ actionId: offer.actionId, action: 'approve' }, { storage }, false, scoped)
).json();
assert.equal(committed.status, 'executed');
assert.equal(committed.output, 'Reserved 5');
assert.ok(!('actionId' in committed));
const replayStream = await post({ threadId: id, restore: true }, {}, true);
assert.ok((await replayStream.text()).includes(offer.actionId));
assert.equal((await (await post({ threadId: id, restore: true })).json()).output, 'Reserved 5');
const conflict = await post({ actionId: offer.actionId, action: 'reject' });
assert.equal(conflict.status, 409);
assert.deepEqual(await conflict.json(), { error: 'thread_conflict' });
assert.deepEqual(writes, [4, 5]);
const stream = await post({ question: 'Reserve four' }, {}, true);
const events = await stream.text();
assert.match(events, /event: progress.*generate.*preview.*event: result.*pending/s);
assert.doesNotMatch(events, /"usage"/);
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

// A reply in a turn with authorized actions is saved without issuing a write.
const { turn, logger: diagnostics } = capture();
const guarded = createAgent({
  logger: diagnostics,
  ...options,
  model: {
    async doGenerate() {
      return {
        content: [{ type: 'text', text: 'How many guests?' }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  },
});
const answer = await guarded.run('What would four cost?', { storage });
assert.equal(answer.output, 'How many guests?');
assert.equal(turn.totalTokens, 3);
const restoredAnswer = await guarded.restore(answer.threadId, { storage });
assert.equal(restoredAnswer.output, answer.output);
assert.equal(restoredAnswer.status, 'completed');
const empty = await post({ threadId: answer.threadId, restore: true }, {}, false, guarded);
assert.equal(empty.status, 200);
const { usage: restoredUsage, ...wireAnswer } = restoredAnswer;
assert.equal(restoredUsage.requests, 0);
assert.deepEqual(await empty.json(), wireAnswer);
assert.deepEqual(writes, [4, 5]);

// The same lookup and final answer use two calls with or without authorized actions.
for (const enabled of [false, true]) {
  let requests = 0;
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
  const { turn, logger: diagnostics } = capture();
  const a = createAgent({
    logger: diagnostics,
    ...options,
    tools: enabled ? { lookup, change } : { lookup },
    model: {
      async doGenerate({ tools }) {
        assert.ok(tools);
        const part =
          ++requests === 1 ? { type: 'tool-call', toolName: 'lookup', input: '{}' } : { type: 'text', text: '4' };
        return { content: [part], usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } };
      },
    },
  });
  const result = await a.run('How many seats?', { storage, tokenBudget: 4, signal });
  assert.equal(result.output, '4');
  assert.equal(turn.totalTokens, 4);
  assert.equal(requests, 2);
}

// A disconnected client cannot authorize a queued write. Once dispatched,
// preserve the receipt even if the client is gone.
for (const during of ['load', 'claim', 'execute']) {
  const controller = new AbortController();
  const offer = await (await post({ question: 'Reserve five' })).json();
  const target = agent;
  const scopedStore = {
    ...storage,
    load(key) {
      if (during === 'load') controller.abort();
      return storage.load(key);
    },
    save(key, value) {
      const saved = storage.save(key, value);
      if (during === 'claim' && JSON.parse(value.state).action?.state === 'claimed') controller.abort();
      return saved;
    },
  };
  const before = writes.length;
  const request = new Request('https://booking.example/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: controller.signal,
    body: JSON.stringify({ actionId: offer.actionId, action: 'approve' }),
  });
  const response = target.handle(request, {
    storage: scopedStore,
    context: during === 'execute' ? controller : undefined,
  });
  if (during === 'load') await assert.rejects(response, { name: 'AbortError' });
  else await response;
  const state = await agent.restore(offer.threadId, { storage });
  assert.equal(writes.length - before, during === 'execute' ? 1 : 0);
  if (during === 'load') {
    assert.equal(state.status, 'pending');
    assert.equal(state.actionId, offer.actionId);
    assert.deepEqual(state.changes, offer.changes);
  } else assert.equal(state.status, during === 'claim' ? 'not_executed' : 'executed');
}

// Only the host write can confirm that a stale revision prevented execution.
for (const stage of ['execute', 'validate']) {
  const conflict = new VersionConflictError('private revision');
  const update = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    inputSchema: z.object({}),
    outputSchema: z.string().refine(() => {
      throw conflict;
    }),
    preview: () => ({ revision: '1', summary: 'Reserve?', changes: { guests: 4 } }),
    async execute() {
      if (stage === 'execute') throw conflict;
      return 'Saved';
    },
  });
  const session = createAgent({ ...options, tools: { change: update } });
  const { actionId, threadId } = await session.run('Reserve four', { storage });
  const reply = session.run({ actionId, action: 'approve', storage });
  if (stage === 'execute') assert.equal((await reply).status, 'not_executed');
  else await assert.rejects(reply, error => error === conflict);
  const saved = await session.restore(threadId, { storage });
  assert.equal(saved.status, stage === 'execute' ? 'not_executed' : 'outcome_unknown');
  assert.ok(!JSON.stringify([saved, rows.get(threadId)]).includes('private revision'));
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
  });
  const { actionId: lostId, threadId } = await recovery.run('Reserve four', { storage });
  await assert.rejects(recovery.run({ actionId: lostId, action: 'approve', storage }), /Lost reply/);
  const result = await recovery.restore(threadId, { storage });
  assert.equal(result.status, 'outcome_unknown');
  assert.equal(result.actionId, lostId);
  await assert.rejects(recovery.run({ actionId: lostId, action: 'approve', storage }), Error);
  assert.ok(!JSON.stringify(rows.get(threadId)).includes('Lost reply'));
  assert.equal(attempts, 1);
}

// A managed immediate write has a durable lookup key, even without an approved revision.
{
  const receipts = new Map();
  const change = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    inputSchema: z.object({}),
    outputSchema: z.string(),
    preview: () => assert.fail('Unexpected preview'),
    execute(_, { actionId, revision }) {
      assert.equal(revision, undefined);
      if (actionId === undefined) return 'Direct';
      receipts.set(actionId, 'Reserved');
      throw new Error('Lost reply');
    },
  });
  assert.equal(await change({}, { preview: false }), 'Direct');
  const session = createAgent({ ...options, tools: { change } });
  const threadId = crypto.randomUUID();
  await assert.rejects(session.run('Reserve four', { storage, newThreadId: threadId, preview: false }), /Lost reply/);
  const saved = await session.restore(threadId, { storage });
  assert.equal(saved.status, 'outcome_unknown');
  assert.ok(saved.actionId);
  assert.equal(receipts.get(saved.actionId), 'Reserved');
  assert.equal(saved.actionId, JSON.parse(rows.get(threadId).state).action.id);
  for (const stream of [false, true]) {
    const response = await post({ threadId, restore: true }, { storage }, stream, session);
    const body = await response.text();
    assert.match(body, /outcome_unknown/);
    assert.ok(!body.includes(saved.actionId));
  }
  await assert.rejects(session.run({ actionId: saved.actionId, action: 'approve', storage }), {
    reason: 'thread_conflict',
  });
  await assert.rejects(session.run('Retry', { threadId, storage, preview: false }), { reason: 'thread_conflict' });
  assert.equal(receipts.size, 1);
}

// JavaScript callbacks cannot silently read missing approval fields.
{
  let attempts = 0;
  const invalid = tool({
    id: 'booking.update',
    description: 'Reserve seats',
    inputSchema: z.object({}),
    outputSchema: z.string(),
    preview: () => ({ revision: 'v1', summary: 'Reserve?', changes: { guests: 4 } }),
    execute(_, { misspelledRevision }) {
      attempts++;
      return String(misspelledRevision);
    },
  });
  const warnings = [];
  const logger = { ...console, debug() {}, info() {}, error() {}, warn: entry => warnings.push(entry) };
  const session = createAgent({ ...options, logger, tools: { change: invalid } });
  const { actionId, threadId } = await session.run('Reserve four', { storage });
  await assert.rejects(session.run({ actionId, action: 'approve', storage }), /Unknown action context field/);
  assert.equal((await session.restore(threadId, { storage })).status, 'outcome_unknown');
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
  let previews = 0;
  const session = createAgent({
    ...options,
    tools: {
      change: tool({
        id: 'booking.update',
        description: 'Reserve the selected seat',
        enabled: context => !!context.selected,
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
      async doGenerate({ prompt, tools }) {
        assert.ok(prompt[1].content[0].text.includes(JSON.stringify(ephemeral)));
        assert.equal(
          tools.some(tool => tool.name === 'change'),
          selected,
        );
        if (proposed) return { content: [{ type: 'text', text: 'Which seat?' }] };
        proposed = true;
        return { content: [{ type: 'tool-call', toolName: 'change', input: '{}' }] };
      },
    },
  });
  const result = await session.run('Reserve it', { storage, ephemeral, context: ephemeral });
  assert.ok(proposed);
  assert.equal(previews, selected ? 1 : 0);
  assert.equal(result.status, selected ? 'pending' : 'completed');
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
  await assert.rejects(target.handle(request(), { storage }), { name: 'AbortError' });
  await assert.rejects(target.handle(request(), { storage }), { name: 'AbortError' });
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
  const failure = await post({ question: 'hello' }, {}, false, invalid);
  assert.equal(failure.status, 500);
  assert.deepEqual(await failure.json(), { error: 'error' });
  const streamed = await (await post({ question: 'hello' }, {}, true, invalid)).text();
  assert.match(streamed, /event: error.*"error":"error"/s);
  assert.doesNotMatch(streamed, /provider/);
}

// The previous SDK stored a bare UUID as the pending action ID.
{
  const old = await agent.run('Reserve five', { storage });
  const row = JSON.parse(rows.get(old.threadId).state);
  const legacyId = crypto.randomUUID();
  row.action.id = legacyId;
  rows.get(old.threadId).state = JSON.stringify(row);
  const before = writes.length;
  await assert.rejects(agent.restore(old.threadId, { storage }), Error);
  await assert.rejects(agent.run({ actionId: legacyId, action: 'approve', storage }), TypeError);
  assert.equal((await post({ actionId: legacyId, action: 'approve' }, { storage })).status, 400);
  assert.equal((await post({ threadId: old.threadId, actionId: legacyId, approved: true })).status, 400);
  assert.equal(writes.length, before);
}

{
  const immediate = createAgent({ model, tools: { change }, version: '1' });
  const before = writes.length;
  const batches = [];
  const saved = await immediate.run('Reserve five', {
    storage: {
      ...storage,
      save(id, thread, added) {
        batches.push(added.map(m => m.messageId));
        return storage.save(id, thread);
      },
    },
    preview: false,
  });
  assert.deepEqual(batches, [[1], [2]]);
  assert.equal(saved.status, 'executed');
  assert.equal(writes.length, before + 1);
  const pending = await immediate.run('Reserve five', { storage });
  assert.equal(pending.status, 'pending');
  await assert.rejects(immediate.run({ actionId: pending.actionId, action: 'approve', storage, preview: false }));
  assert.equal(writes.length, before + 1);
}

// Reusing the host options for a subsequent request must not redirect the first one.
for (const path of ['run', 'stream', 'json', 'sse']) {
  const before = writes.length;
  const access = { storage, preview: true };
  async function ask() {
    const question = 'Reserve four';
    if (path === 'run') return agent.run(question, access);
    if (path === 'stream') return agent.stream(question, access).result;
    Object.defineProperties(access, { files: { get: assert.fail }, output: { get: assert.fail } });
    const request = new Request('https://booking.example/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: path === 'sse' ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify({ question }),
    });
    const response = await agent.handle(request, access);
    return path === 'json' ? response.json() : JSON.parse((await response.text()).split('event: result\ndata: ')[1]);
  }
  const job = ask();
  access.preview = false;
  access.storage = { load: assert.fail, save: assert.fail };
  const result = await job;
  assert.equal(result.status, 'pending', path);
  assert.ok(rows.has(result.threadId));
  assert.equal(writes.length, before);
}

{
  const inherited = Object.assign(Object.create({ preview: false }), { storage });
  assert.throws(() => agent.stream('Reserve four', inherited), /Inherited preview/);
  const hidden = Object.defineProperty({ preview: true }, 'storage', { value: storage });
  assert.equal((await agent.stream('Reserve four', hidden).result).status, 'pending');
}
