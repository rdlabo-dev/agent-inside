import { openAiModels } from '../../../../examples/typescript/support/models.mjs';
import { historyKey, threadKey } from '../dist/conversation/thread-store.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { threadSnapshot as codec } from '../dist/context/snapshot.js';
const fixture = readFileSync(new URL('./snapshot.v1.json', import.meta.url), 'utf8');
test('portable snapshots preserve checkpoints, reject missing pairs, nonfinite numbers and conflicting receipts', () => {
  const state = codec.decode(fixture);
  assert.deepEqual(JSON.parse(codec.encode(state)), JSON.parse(fixture));
  assert.equal(codec.schema().properties.schemaVersion.const, 1);
  assert.throws(() => codec.decode(fixture.replace('schemaVersion', 'schema_version')));
  assert.throws(() => codec.decode(fixture.replace('Version":1', 'Version":2')));
  assert.throws(() => codec.encode({ ...state, recent: ['blue', '12'] }));
  const raw = fixture.replace('"sku"', '"__proto__":1,"sku"');
  assert.deepEqual(codec.decode(raw), JSON.parse(raw).state);
  const op = state.history.observations[0].tools[0];
  op.result = [{ stock: 12, note: undefined }];
  const restored = codec.decode(codec.encode(state));
  assert.deepEqual(restored.history.observations[0].tools[0].result, [{ stock: 12 }]);
  assert.ok(Object.hasOwn(op.result[0], 'note'));
  for (const result of [NaN, Infinity, undefined, [undefined], { stock: Infinity }]) {
    op.result = result;
    assert.throws(() => codec.encode(state));
  }
  op.result = Object.defineProperty({ secret: 1 }, 'toJSON', { value: () => ({}) });
  assert.throws(() => codec.encode(state), /toJSON/);
  op.result = 12;
  state.write = { name: 'reserve', key: 'key', state: 'claimed', version: '1' };
  state.interrupt = { interruptId: 'other', name: 'reserve', state: 'claimed', version: '1' };
  assert.throws(() => codec.encode(state));
  delete state.write;
  Object.defineProperty(state, 'toJSON', { value: () => ({ history: state.history, recent: state.recent }) });
  assert.deepEqual(codec.decode(codec.encode(state)), state);
});

import { ToolKind, tool } from '@agent-inside/core';
import { fixtureAgent as createAgent } from './runtime-fixture.mjs';
import { actionSdk, lockedStore } from './action-fixture.mjs';
import { z } from 'zod';
for (const resolution of ['approved', 'declined', 'expired', 'invalidated', 'save failed'])
  test('observe durable interrupt ' + resolution, async () => {
    const events = [];
    const { thread, store } = setup();
    const options = {
      onEvent(e) {
        if (e.type.startsWith('interrupt.')) {
          events.push(e);
          throw Error('audit offline');
        }
      },
    };
    const first = await thread.run('reserve', options);
    const state = [...store.rows.values()][0];
    if (resolution === 'expired') state.interrupt.expiresAt = 0;
    if (resolution === 'invalidated') state.interrupt.previewJson = 'changed';
    if (resolution === 'save failed')
      store.save = async () => {
        throw Error('offline');
      };
    const decision = { interruptId: first.interrupt.interruptId, approved: resolution !== 'declined' };
    const result = await thread.resume(decision, options);
    await thread.resume(decision, options);
    assert.deepEqual(
      events.map(e => e.resolution),
      resolution === 'save failed' ? [undefined] : [undefined, resolution],
    );
    assert.equal(events[0].type, 'interrupt.created');
    assert.doesNotMatch(JSON.stringify(events), /interruptId|Reserve red|sku/);
    if (resolution === 'approved') assert.equal(result.finishReason, 'completed');
  });
test('display the same action title during execution and approval without changing its identity', async () => {
  const events = [];
  const { thread, store } = setup({ title: 'Wine reservation' });
  const { interrupt } = await thread.run('reserve', { onEvent: e => events.push(e) });
  assert.equal(interrupt.title, 'Wine reservation');
  assert.equal(interrupt.summary, 'Reserve red');
  assert.equal([...store.rows.values()][0].interrupt.name, 'reserve');
  for (const type of ['tool.started', 'tool.completed']) {
    const event = events.find(e => e.type === type);
    assert.equal(event.name, 'reserve');
    assert.equal(event.title, interrupt.title);
  }
});

function setup({ title, approval = true, reconcile, execute } = {}) {
  const store = lockedStore(),
    log = [];
  const reserve = tool({
    kind: ToolKind.Action,
    title,
    inputSchema: z.object({ sku: z.string() }),
    description: 'Reserve',
    ...(!approval && { approval: 'not_required' }),
    preview: () => ({ summary: 'Reserve red', revision: 'v1', changes: {} }),
    execute: execute ?? (() => ({ ok: true })),
    ...(reconcile && { reconcile }),
  });
  const agent = createAgent({
    tools: { reserve },
    provider: actionSdk(log),
    execution: { version: 'v1' },
    storage: { conversations: store },
  });
  const thread = agent.thread();
  return { store, log, thread, agent };
}
for (const approval of [true, false])
  for (const outcome of ['completed', 'not_executed']) {
    test('reconcile ' + JSON.stringify({ approval, outcome }), async () => {
      const keys = [],
        lookups = [];
      let status = 'unknown';
      const { agent, thread, store, log } = setup({
        approval,

        execute(_, ctx) {
          keys.push(ctx.idempotencyKey);
          throw Error('lost');
        },
        reconcile({ idempotencyKey }) {
          lookups.push(idempotencyKey);
          return status;
        },
      });
      const first = await thread.run('reserve');
      const decision = approval ? { approved: true, interruptId: first.interrupt.interruptId } : null;
      if (approval) await thread.resume(decision);
      function retry() {
        const t = agent.thread({ id: thread.id });
        return approval ? t.resume(decision) : t.run('new request');
      }
      const count = log.length;
      assert.equal((await retry()).errorCode, 'thread_conflict');
      // Native callback results must not gain authority through JS key coercion.
      status = ['completed'];
      assert.equal((await retry()).errorCode, 'thread_conflict');
      if (approval) assert.equal((await thread.run('other')).errorCode, 'thread_conflict');
      status = { status: 'completed', text: '   ' };
      assert.equal((await retry()).errorCode, 'thread_conflict');
      status = outcome;
      const save = store.save;
      store.save = async () => {
        throw Error('offline');
      };
      const failed = await retry();
      assert.equal(failed.errorCode, 'internal_error');
      assert.match(failed.text, outcome === 'completed' ? /completed/ : /not executed/);
      store.save = save;
      const [turn, repeat] = await Promise.all(approval ? [retry(), retry()] : [retry()]);
      if (approval) {
        assert.equal(repeat.actionStatus, outcome);
        assert.equal(turn.actionStatus, outcome);
      } else assert.equal(turn.errorCode, 'thread_conflict');
      assert.match(turn.text, outcome === 'completed' ? /completed/ : /not executed/);
      assert.equal(log.length, count);
      if (approval)
        assert.deepEqual([...store.rows.values()][0].recent, [
          'reserve',
          'Awaiting confirmation. No action taken.',
          'Confirmed.',
          turn.text,
        ]);
      assert.equal(keys.length, 1);
      assert.ok(keys[0]);
      assert.deepEqual(lookups, Array(5).fill(keys[0]));
    });
  }

test('old approval cannot resolve a newer request and duplicate submissions do no work', async () => {
  let writes = 0;
  const { store, thread, log } = setup({ execute: () => ++writes });
  const first = await thread.run('reserve');
  const stale = { interruptId: first.interrupt.interruptId, approved: true };
  await thread.resume({ ...stale, approved: false });
  const again = createAgent({
    provider: actionSdk(log),
    storage: { conversations: store },
    execution: { version: 'v1' },
    tools: {
      reserve: tool({
        kind: ToolKind.Action,
        inputSchema: z.object({ sku: z.string() }),
        description: 'Reserve',
        preview: () => ({ summary: 'Reserve red', revision: 'v1', changes: {} }),
        execute: () => ++writes,
      }),
    },
  }).thread({ id: thread.id });
  const next = await again.run('reserve');
  const valid = { ...stale, interruptId: next.interrupt.interruptId };
  const calls = log.length;
  assert.equal((await again.resume(stale)).errorCode, 'invalid_request');
  assert.equal(writes, 0);
  await Promise.all([again.resume(valid), again.resume(valid)]);
  assert.equal(writes, 1);
  assert.equal(log.length, calls);
});
test('abandoning progress and a failing observer cannot discard a completed tool or charges', async () => {
  let writes = 0;
  const { thread, store } = setup({
    approval: false,

    execute: () => ++writes,
  });
  const run = thread.runStreamed('reserve', {
    onEvent(e) {
      if (e.type === 'tool.completed') throw Error('observer offline');
    },
    limits: { tokenBudget: 10000 },
  });
  for await (const e of run.events) if (e.type === 'tool.started') break;
  const turn = await run.result;
  assert.equal(turn.finishReason, 'completed');
  assert.equal(writes, 1);
  assert.ok(turn.usage.totalTokens > 0);
  assert.equal([...store.rows.values()][0].recent.at(-1), turn.text);
});

test('snapshot wire fixtures have stable versions, indices and argument encoding', () => {
  const cases = JSON.parse(readFileSync(new URL('./snapshot-cases.v1.json', import.meta.url), 'utf8'));
  for (const { name, state, valid } of cases) {
    const data = JSON.stringify({ schemaVersion: 1, state });
    if (valid) assert.deepEqual(JSON.parse(codec.encode(codec.decode(data))).state, state, name);
    else assert.throws(() => codec.decode(data), undefined, name);
  }
});

for (const route of ['sdk', 'workers'])
  test(route + ' keeps user corrections through two compactions and a restart', async () => {
    const store = lockedStore(),
      threadId = crypto.randomUUID();
    const { compact } = await import('../dist/context/conversation.js');
    const messages = [
      'France only',
      'Initial '.repeat(600),
      'Correction: Italy only',
      'Corrected '.repeat(60),
      'later'.repeat(900),
      'reply',
      'other',
      'answer',
      'recent',
      'value',
    ];
    await store.save(
      historyKey(threadKey(threadId, ['local']), []),
      codec.encode({
        history: { messages: messages.map(compact), observations: [{ turn: 1, references: [{ id: 'internal-7' }] }] },
        pending: messages.slice(0, -6),
        recent: messages.slice(-6),
      }),
    );
    const seen = [];
    const choice = choice => ({ type: 'choice', choice, confidence: 1 });
    function decide({ questions }) {
      return {
        answers: questions.difficulty
          ? { difficulty: choice('routine') }
          : {
              review: choice('accept'),
              ...Object.fromEntries(
                Object.keys(questions)
                  .filter(k => k.startsWith('retain_'))
                  .map(k => [k, choice('keep')]),
              ),
            },
        tokens: 1,
      };
    }
    const sdk = actionSdk([]);
    sdk.decide = async input => decide(input);
    sdk.models.routine.doGenerate = async ({ prompt }) => {
      seen.push(prompt);
      return {
        content: [{ type: 'text', text: 'Updated' }],
        finishReason: { unified: 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    };
    const { workersProvider } = await import('@agent-inside/core/cloudflare');
    const workers = workersProvider(
      {
        async run(_, body) {
          if (body.questions)
            return {
              result: { answers: decide(body).answers, usage: { input_tokens: 1, output_tokens: 1 } },
            };
          seen.push(body.input);
          const compact = body.tools.some(t => t.name === 'save_summary');
          return {
            status: 'completed',
            usage: { total_tokens: 2 },
            output: [
              {
                type: 'function_call',
                name: compact ? 'save_summary' : 'answer_question',
                arguments: JSON.stringify(compact ? { summary: 'Updated' } : { message: 'Updated' }),
              },
            ],
          };
        },
      },
      'gw',
      { models: openAiModels('') },
    );
    for (let i = 0; i < 2; i++) {
      const agent = createAgent({
        provider: route === 'sdk' ? sdk : workers,

        storage: { conversations: store },
      });
      const turn = await agent.thread({ id: threadId }).run('continue ' + i);
      assert.equal(turn.finishReason, 'completed');
      const entry = turn.trace.find(t => t.stage === 'compact');
      assert.equal(entry.compaction.accepted, true);
      assert.ok(entry.compaction.beforeBytes > entry.compaction.afterBytes);
      assert.doesNotMatch(JSON.stringify(turn.trace), /Italy|internal-7/);
    }

    const state = codec.decode(await store.load(historyKey(threadKey(threadId, ['local']), [])));
    assert.deepEqual(state.checkpoint.constraints.slice(0, 2), ['France only', 'Correction: Italy only']);
    assert.deepEqual(state.history.observations.find(r => r.turn === 1).references, [{ id: 'internal-7' }]);
    assert.match(JSON.stringify(seen.at(-1)), /Italy only/);
    assert.doesNotMatch(JSON.stringify(seen), /internal-7/);
  });

test('snapshot v1 JSON Schema changes require an explicit contract review', () => {
  const frozen = JSON.parse(
    readFileSync(new URL('../../../../test/fixtures/thread-snapshot.v1.schema.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(codec.schema(), frozen);
});

for (const approved of [true, false]) {
  test('display window survives confirmation ' + JSON.stringify({ approved }), async () => {
    const { thread, store } = setup();
    const first = await thread.run('reserve');
    const recent = () => [...store.rows.values()][0].recent;
    assert.equal(recent().length, 2);
    await thread.resume({ interruptId: first.interrupt.interruptId, approved });
    assert.equal(recent().length, 4);
    assert.equal([...store.rows.values()][0].history.messages.length, 4);
  });
}

test('a new request looks up the business receipt after a committed action loses its response', async () => {
  const writes = [],
    lookups = [];
  const reserve = tool({
    kind: ToolKind.Action,
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    approval: 'not_required',
    execute(_, { idempotencyKey }) {
      writes.push(idempotencyKey);
      throw Error('response lost');
    },
    async reconcile({ idempotencyKey }) {
      lookups.push(idempotencyKey);
      return writes.includes(idempotencyKey) ? 'completed' : 'unknown';
    },
  });
  const store = lockedStore();
  function connect() {
    return createAgent({
      provider: actionSdk([]),
      tools: { reserve },
      execution: { version: '1' },
      storage: { conversations: store },
    });
  }
  const first = await connect()
    .thread()
    .run('reserve', { limits: { tokenBudget: 50000 } });
  const thread = connect().thread({ id: first.threadId });
  assert.deepEqual(lookups, []);
  assert.equal(writes.length, 1);
  const resumed = await thread.run('new request', { limits: { tokenBudget: 0 } });
  assert.equal(resumed.errorCode, 'thread_conflict');
  assert.match(resumed.text, /Previous action completed/);
  assert.equal(writes.length, 1);
  assert.ok(writes[0]);
  assert.deepEqual(lookups, writes);
});

test('a v1 pending action survives a change in schema field order', async () => {
  const store = lockedStore();
  const writes = [];
  function connect(shape) {
    const reserve = tool({
      kind: 'action',
      description: 'Reserve',
      inputSchema: z.object(shape),
      preview: () => ({ summary: 'Reserve red', revision: '1', changes: {} }),
      execute: input => writes.push(input),
    });
    return createAgent({
      provider: actionSdk([]),
      tools: { reserve },
      execution: { version: '1' },
      storage: { conversations: store },
    });
  }
  const sku = z.string(),
    qty = z.number().default(2);
  const first = await connect({ sku, qty }).thread().run('reserve');
  const row = [...store.rows.values()][0];
  assert.equal(row.interrupt.args, '{"sku":"red","qty":2}');
  const thread = connect({ qty, sku }).thread({ id: first.threadId });
  await thread.resume({ interruptId: first.interrupt.interruptId, approved: true });
  assert.deepEqual(writes, [{ sku: 'red', qty: 2 }]);
});

test('reject misplaced transcripts, misspelled settings', async () => {
  const provider = actionSdk([]);
  const tools = {
    stock: tool({ kind: ToolKind.Read, description: 'stock', inputSchema: z.object({}), execute: () => 1 }),
  };
  const execution = { version: 'v1' };
  const options = { provider, tools, execution, storage: { conversations: lockedStore() } };
  assert.throws(() => createAgent({ provider, transcript: {} }), /transcript/);
  await assert.rejects(createAgent({ provider }).run('hi', { limits: { maxStep: 1 } }), /maxStep/);
  assert.throws(() => createAgent({ ...options, execution: { ...execution, ttl: 1 } }), /ttl/);
});

test('an omitted projection drops the whole exchange while retaining host references', async () => {
  const store = lockedStore();
  const reserve = {
    tool: tool({
      kind: 'read',
      description: 'Read reservation',
      inputSchema: z.object({ sku: z.string() }),
      execute: async () => 'private-result',
    }),
    retain: () => undefined,
    references: () => 'host-only',
  };
  const agent = createAgent({
    provider: actionSdk([]),
    tools: { reserve },
    storage: { conversations: store },
  });
  const turn = await agent.thread().run('reserve');
  assert.equal(turn.finishReason, 'completed');
  const [state] = store.rows.values();
  const saved = state.history.observations.at(-1);
  assert.equal(saved.tools, undefined);
  assert.deepEqual(saved.references, [{ name: 'reserve', value: 'host-only' }]);
  assert.doesNotMatch(JSON.stringify(state), /private-result/);
});

test('dates use the same UTC representation in model and history', async () => {
  const store = lockedStore();
  const log = [];
  const when = new Date(0);
  const reserve = tool({
    kind: ToolKind.Read,
    inputSchema: z.object({ sku: z.string() }),
    description: 'stock',
    execute: () => [{ when, note: undefined }],
  });
  const agent = createAgent({
    provider: actionSdk(log),
    tools: { reserve },
    storage: { conversations: store },
  });
  const turn = await agent.thread().run('stock');
  assert.equal(turn.finishReason, 'completed');
  assert.match(JSON.stringify(log), /1970-01-01T00:00:00.000Z/);
  const [state] = store.rows.values();
  assert.deepEqual(state.history.observations.at(-1).tools[0].result, [{ when: when.toISOString() }]);
});

for (const completed of [true, false]) {
  test('cancelling a dispatched approval preserves its outcome, completed=' + completed, async () => {
    const controller = new AbortController();
    let writes = 0;
    const { thread } = setup({
      execute() {
        writes++;
        controller.abort();
        if (!completed) throw Error('lost receipt');
      },
    });
    const { interrupt } = await thread.run('reserve');
    const decision = { approved: true, interruptId: interrupt.interruptId };
    const result = await thread.resume(decision, { signal: controller.signal });
    assert.equal(result.finishReason, 'cancelled');
    assert.equal(result.text, completed ? 'Action completed.' : 'Action outcome unknown. Check before retrying.');
    assert.equal((await result.toResponse().json()).message, result.text);
    assert.equal((await thread.resume(decision)).text, result.text);
    assert.equal(writes, 1);
  });
}

test('a malformed write is never acknowledged', () => {
  assert.throws(() =>
    codec.encode({
      history: { messages: [] },
      recent: [],
      write: { name: 'reserve', version: '1', key: 'key', state: ['completed'] },
    }),
  );
});

test('a cheaper quote needs fresh consent and cannot replace the original spending limit', async () => {
  let price = 19500,
    writes = 0,
    blocked = 0;
  const limit = 20000; // Loaded from the original request by the host.
  const reserve = tool({
    kind: 'action',
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    preview() {
      if (price > limit) {
        blocked++;
        throw Error('Over budget');
      }
      return { revision: String(price), summary: 'Reserve', changes: { totalJPY: { after: price } } };
    },
    execute() {
      writes++;
    },
  });
  const agent = createAgent({
    provider: actionSdk([]),
    tools: { reserve },
    execution: { version: 'v1' },
    storage: { conversations: lockedStore() },
  });
  const thread = agent.thread();
  const first = await thread.run('Reserve up to 20000 JPY');
  const approve = turn => thread.resume({ interruptId: turn.interrupt.interruptId, approved: true });
  price = 18000;
  const next = await approve(first);
  assert.notEqual(first.interrupt.interruptId, next.interrupt.interruptId);
  assert.equal(next.interrupt.changes.totalJPY.after, 18000);
  assert.equal((await approve(first)).errorCode, 'invalid_request');
  price = 20500;
  const stopped = await approve(next);
  assert.equal(stopped.interrupt, undefined);
  assert.deepEqual([blocked, writes], [1, 0]);
});

test('snapshot encoding rejects a recent list whose iterator hides an inconsistent storage order', () => {
  class LatestFirst extends Array {
    *[Symbol.iterator]() {
      for (let i = this.length - 1; i >= 0; i--) yield this[i];
    }
  }
  const history = { messages: ['question', 'answer'] };
  const recent = new LatestFirst('answer', 'question');
  assert.throws(() => codec.encode({ history, recent }), /Inconsistent thread snapshot/);
});

test('a verified claim may supply public receipt text without another write', async () => {
  let writes = 0;
  let allowed = true;
  let revoke = true;
  const { thread, store } = setup({
    execute() {
      writes++;
      throw Error('lost');
    },
    reconcile() {
      if (revoke) allowed = false;
      return { status: 'completed', text: 'Reserved four seats.' };
    },
  });
  const first = await thread.run('reserve');
  const decision = { interruptId: first.interrupt.interruptId, approved: true };
  await thread.resume(decision);
  const settings = { context: () => (allowed ? {} : null) };
  const denied = await thread.resume(decision, settings);
  assert.equal(denied.errorCode, 'forbidden');
  assert.doesNotMatch(denied.text, /Reserved four seats/);
  assert.doesNotMatch(JSON.stringify([...store.rows.values()]), /Reserved four seats/);
  revoke = false;
  allowed = true;
  const turn = await thread.resume(decision, settings);
  assert.equal(turn.actionStatus, 'completed');
  assert.equal(turn.text, 'Reserved four seats.');
  assert.equal(writes, 1);
});
