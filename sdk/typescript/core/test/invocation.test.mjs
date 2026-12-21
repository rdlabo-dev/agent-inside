import { sdkOptions, scenarioAgent as register } from '../../../../test/model-fixture.mjs';
import { openAiModels } from '../../../../examples/typescript/support/models.mjs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { MockLanguageModelV4 } from 'ai/test';
import { fixtureAgent as createAgent } from './runtime-fixture.mjs';
import { ToolKind, tool } from '@agent-inside/core';
import { workersProvider } from '@agent-inside/core/cloudflare';

function choice(choice) {
  return { type: 'choice', choice, confidence: 1 };
}
function setup(kind, options = {}) {
  const requests = [];
  let failures = options.failures ?? 0;
  const answer = () => options.answers?.shift() ?? 'Done';
  function generate(cap) {
    requests.push(cap);
    if (failures-- > 0)
      throw Object.assign(new Error('busy'), {
        status: 503,
        usage: { total_tokens: options.failedTokens ?? 0 },
        headers: { 'retry-after': '0' },
      });
  }
  function answers(questions) {
    return questions.difficulty ? { difficulty: choice('routine') } : { review: choice('accept') };
  }
  if (kind === 'workers') {
    return {
      requests,
      provider: workersProvider(
        {
          async run(model, body, { gateway }) {
            options.timeouts?.push(gateway.requestTimeoutMs);
            if (body.questions)
              return {
                result: { answers: answers(body.questions), usage: { input_tokens: 1, output_tokens: 1 } },
              };
            generate(body.max_output_tokens);
            return {
              status: 'completed',
              output: [
                {
                  type: 'function_call',
                  name: options.read ? 'stock' : 'answer_question',
                  arguments: JSON.stringify(options.read ? {} : { message: answer() }),
                },
              ],
              usage: { total_tokens: 5 },
            };
          },
        },
        'gateway',
        { models: openAiModels(''), maxOutputTokens: 200 },
      ),
    };
  }
  const model = new MockLanguageModelV4({
    modelId: 'local',
    async doGenerate({ maxOutputTokens }) {
      generate(maxOutputTokens);
      return {
        content: [{ type: 'text', text: answer() }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: { inputTokens: { total: 3 }, outputTokens: { total: 2 } },
        warnings: [],
      };
    },
  });
  return {
    requests,
    provider: {
      models: { routine: model, reasoning: model, advanced: model },
      async decide({ questions }) {
        return { answers: answers(questions), tokens: 2 };
      },
    },
  };
}

for (const kind of ['workers', 'sdk']) {
  test(kind + ' shares the default and zero generation budgets', async () => {
    for (const maxSteps of [undefined, 0, 2]) {
      const { provider, requests } = setup(kind, { failures: 10 });
      const agent = createAgent({ provider });
      const turn = await agent.run('hi', { limits: { maxRetries: 9, maxSteps } });
      assert.equal(requests.length, maxSteps ?? 5);
      if (maxSteps === 0) assert.equal(turn.finishReason, 'max_steps');
    }
  });

  test(kind + ' applies independent generation ceilings without mutating shared settings', async () => {
    const { provider, requests } = setup(kind);
    const thread = createAgent({ provider }).thread();
    for (const limits of [{ maxOutputTokens: 41 }, Object.create({ maxOutputTokens: 95 })]) {
      const result = thread.run('hi', { limits });
      limits.maxOutputTokens = 123;
      assert.equal((await result).finishReason, 'completed');
    }
    assert.deepEqual(requests, [41, 95]);
  });

  test(kind + ' charges actual usage across admission limits', async () => {
    const { provider, requests } = setup(kind);
    const agent = createAgent({ provider });
    for (const [limitTokens, used] of [
      [0, 0],
      [1, 2],
      [3, 7],
    ]) {
      const turn = await agent.run('hi', { limits: { tokenBudget: limitTokens } });
      assert.equal(turn.finishReason, 'budget_exceeded');
      assert.equal(turn.usage.totalTokens, used);
    }
    assert.equal(requests.length, 1);
  });

  test(kind + ' reports all tokens to the host even when the HTTP turn stops at its limit', async () => {
    const { provider, requests } = setup(kind);
    const agent = createAgent({ provider });
    const totals = [];
    const response = await agent.handle(
      new Request('https://shop.test/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'hi' }),
      }),
      {
        limits: { tokenBudget: 3 },
        onEvent(event) {
          if (event.type === 'run.completed') totals.push(event.totalTokens);
        },
      },
    );
    assert.equal(response.status, 429);
    assert.deepEqual(totals, [7]);
    assert.equal(requests.length, 1);
  });

  test(kind + ' charges generation recoveries to both retry and step ceilings', async () => {
    for (const [maxRetries, maxSteps, calls] of [
      [0, 4, 1],
      [2, 1, 1],
      [2, 2, 2],
      [2, 3, 3],
    ]) {
      const { provider, requests } = setup(kind, { failures: 2 });
      const turn = await createAgent({ provider }).run('hi', { limits: { maxRetries, maxSteps } });
      assert.equal(requests.length, calls);
      assert.equal(turn.finishReason === 'completed', calls === 3);
    }
  });
}
test('a retry that spends the last generation on a read stops at max_steps', async () => {
  const { provider, requests } = setup('workers', { failures: 1, read: true });
  let reads = 0;
  const stock = tool({ kind: ToolKind.Read, description: 'Stock', inputSchema: z.object({}), execute: () => ++reads });
  const turn = await createAgent({ provider, tools: { stock } }).run('Stock?', { limits: { maxSteps: 2 } });
  assert.equal(requests.length, 2);
  assert.equal(reads, 1);
  assert.equal(turn.finishReason, 'max_steps');
  assert.equal(turn.errorCode, 'exhausted');
});

test('Workers cannot widen the provider ceiling through an invocation', async () => {
  const { provider, requests } = setup('workers');
  await createAgent({ provider }).run('hi', { limits: { maxOutputTokens: 250 } });
  assert.deepEqual(requests, [100]);
});
test('a custom direct provider must opt in before accepting an output cap', async () => {
  let calls = 0;
  const provider = {
    models: { routine: 'small', reasoning: 'medium', advanced: 'big' },
    async decide() {
      calls++;
    },
    async transport() {
      calls++;
    },
  };
  const agent = createAgent({ provider });
  await assert.rejects(agent.run('hi', { limits: { maxOutputTokens: 50 } }), /maxOutputTokens/);
  assert.equal(calls, 0);
});

for (const kind of ['sdk', 'workers']) {
  test(kind + ' validates and repairs output before accepting and saving exactly one validated turn', async () => {
    const { provider, requests } = setup(kind, { answers: ['{"count":"invalid"}', '{"count":12}'] });
    const events = [];
    const thread = createAgent({ provider }).thread();
    let parsed = 0;
    const output = z.object({ count: z.number() }).transform(async ({ count }) => {
      parsed++;
      return { remaining: count };
    });
    const stream = thread.runStreamed('quantity', { onEvent: e => events.push(e), output, limits: { maxSteps: 3 } });
    const result = await stream.result;
    assert.equal(result.finishReason, 'completed');
    assert.deepEqual(result.output, { remaining: 12 });
    assert.equal(parsed, 1);
    assert.equal(requests.length, 2);
    assert.equal(result.usage.totalTokens, 12);
    assert.equal(events.filter(e => e.type === 'review.completed').length, 0);
    assert.throws(() => result.toResponse(), /serialize/);
    assert.throws(() => result.toResponse({ serialize: () => runInNewContext('Promise.reject(1)') }), /synchronously/);
    assert.throws(() => result.toResponse({ serialize: async () => ({ ok: true }) }), /synchronously/);
    assert.throws(
      () =>
        result.toResponse({
          async serialize() {
            throw Error('failed');
          },
        }),
      /synchronously/,
    );
    assert.throws(() => result.toResponse({ serialize: () => ({ n: NaN }) }), /synchronously/);
    assert.throws(
      () => result.toResponse({ serialize: () => ({ nested: Promise.reject(Error('failed')) }) }),
      /synchronously/,
    );
    for (const data of [undefined, [undefined]]) {
      assert.throws(() => result.toResponse({ serialize: () => data }), TypeError);
    }
    const reply = result.toResponse({ serialize: () => ({ report: { count: 3, optional: undefined } }) });
    assert.deepEqual((await reply.json()).data, { report: { count: 3 } });
    let invoked = false;
    for (const value of [
      new Date(0),
      {
        get data() {
          invoked = true;
          return 1;
        },
      },
      {
        toJSON() {
          invoked = true;
          return 'hidden';
        },
      },
    ])
      assert.throws(() => result.toResponse({ serialize: () => ({ value }) }), TypeError);
    assert.equal(invoked, false);
    const wire = result.toResponse({ serialize: ({ remaining }) => ({ available: remaining > 0 }) });
    assert.deepEqual(await wire.json(), {
      data: { available: true },
      meta: { threadId: result.threadId, usage: { totalTokens: 12 } },
    });
    assert.equal(wire.headers.get('cache-control'), 'no-store');
    assert.equal(wire.headers.get('x-thread-id'), result.threadId);
    const sse = await stream.toResponse({ serialize: ({ remaining }) => ({ available: remaining > 0 }) });
    const body = await sse.text();
    assert.match(body, /"available":true/);
    assert.doesNotMatch(body, /remaining|invalid|count|event: delta/);
    const next = await thread.run('regular');
    assert.equal(next.text, 'Done');
    assert.ok(!('output' in next));
  });
  test(kind + ' validates output before accepting a revision', async () => {
    const { provider, requests } = setup(kind, { answers: ['{"count":false}', '{"count":12}'] });
    const result = await createAgent({ provider }).run('quantity', {
      output: z.object({ count: z.number() }),
      limits: { maxSteps: 3 },
    });
    assert.deepEqual(result.output, { count: 12 });
    assert.equal(requests.length, 2);
  });
  test(kind + ' malformed output stops within limits and never saves a partial answer', async () => {
    const { provider, requests } = setup(kind);
    let saves = 0;
    const agent = createAgent({
      provider,
      storage: {
        conversations: {
          async load() {},
          async save() {
            saves++;
          },
        },
      },
    });
    const turn = await agent.thread().run('quantity', {
      output: z.object({ count: z.number() }),
      limits: { maxSteps: 1 },
    });
    assert.notEqual(turn.finishReason, 'completed');
    assert.equal(requests.length, 1);
    assert.equal(saves, 0);
    assert.ok(!('output' in turn));
  });
  test(kind + ' timeout includes admission and prevents late work', async t => {
    const timeout = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
    let accepted;
    const { provider, requests } = setup(kind);
    const agent = createAgent({
      provider,
      storage: {
        conversations: {
          async load() {
            timeout.abort();
            accepted = stream.steer('change quantity');
          },
          async save() {
            throw Error();
          },
        },
      },
    });
    const stream = agent.thread().runStreamed('quantity', { limits: { timeoutMs: 5 } });
    const turn = await stream.result;
    assert.equal(accepted, false);
    assert.equal(turn.finishReason, 'cancelled');
    assert.equal(requests.length, 0);
  });
}

test('a failed generation and retry report one total after unsubscribe and observer failure', async () => {
  const { provider } = setup('sdk', { failures: 1, failedTokens: 21 });
  const totals = [];
  assert.throws(() => createAgent({ provider, onUsage() {} }), /onUsage/);
  const agent = createAgent({ provider });
  const { events, result } = agent.runStreamed('hi', {
    limits: { tokenBudget: 100000 },
    onEvent(event) {
      if (event.type === 'run.completed') totals.push(event.totalTokens);
      throw Error('observer offline');
    },
  });

  for await (const event of events) {
    assert.equal(event.type, 'run.started');
    break;
  }
  const turn = await result;
  assert.equal(turn.finishReason, 'completed');
  assert.equal(turn.usage.totalTokens, 28);
  assert.deepEqual(totals, [28]);
});

test('registration settings cannot silently disappear on threads or runs', async () => {
  const { provider, requests } = setup('workers');
  let reads = 0,
    saves = 0;
  const agent = createAgent({
    provider,
    storage: {
      get conversations() {
        reads++;
        return {
          async load() {},
          async save() {
            saves++;
          },
        };
      },
    },
  });
  for (const key of ['storage', 'tools']) {
    const options = Object.create({ [key]: {} });
    assert.throws(() => agent.thread(options), new RegExp(key));
    await assert.rejects(agent.run('hi', options), new RegExp(key));
    await assert.rejects(agent.thread().runStreamed('hi', options).result, new RegExp(key));
  }
  assert.equal(requests.length, 0);
  await agent.thread().run('hi');
  assert.equal(reads, 1);
  assert.equal(saves, 1);
});

test('incomplete persistent adapters fail before a request', () => {
  const { provider } = setup('sdk');
  const agent = register({ model: sdkOptions(provider) });
  for (const key of ['conversations', 'artifacts', 'usage', 'modelHistory'])
    assert.throws(() => agent.threads({ [key]: {} }), new RegExp(key));
});

test('invalid limits fail before classification or generation', async () => {
  const { provider, requests } = setup('sdk');
  let decisions = 0;
  const agent = register({
    ...sdkOptions(provider),
    decide() {
      decisions++;
    },
  });
  for (const limits of [null, [], '10']) await assert.rejects(agent.run('hi', { limits }), TypeError);
  for (const limits of [
    { maxSteps: -1 },
    { maxSteps: 2 ** 32 },
    { maxParallelReads: 0 },
    { maxRetries: -1 },
    { maxOutputTokens: 0 },
    { maxToolOutputBytes: 127 },
    { timeoutMs: 0 },
    { timeoutMs: 2 ** 31 },
    ...[-1, 0.5, NaN, 2 ** 53, null, '1'].map(tokenBudget => ({ tokenBudget })),
  ])
    await assert.rejects(agent.run('hi', { limits }), {
      name: 'RangeError',
      message: new RegExp(Object.keys(limits)[0]),
    });
  for (const limits of [
    { maxTokens: 1 },
    Object.create({ maxTokens: 0 }),
    Object.defineProperty({}, 'maxTokens', { value: 0 }),
  ])
    await assert.rejects(agent.run('hi', { limits }), /maxTokens/);
  await assert.rejects(agent.run('hi', { budget: { limitTokens: 100, store: {} } }), /budget/);
  assert.equal(decisions, 0);
  assert.equal(requests.length, 0);
});

for (const kind of ['workers', 'sdk']) {
  test(kind + ' runs without touching history while preserving authorization and metering', async () => {
    const { provider, requests } = setup(kind);
    const unexpected = () => assert.fail('one-off run touched the conversation store');
    const events = [];
    const agent = createAgent({
      provider,
      storage: { conversations: { load: unexpected, save: unexpected, withLock: unexpected } },
    });
    const config = { onEvent: event => events.push(event) };
    const stream = agent.runStreamed('hi', config);
    const result = await stream.result;
    assert.equal(result.finishReason, 'completed');
    assert.equal(result.threadId, null);
    assert.equal(result.usage.totalTokens, 7);
    assert.throws(() => agent.thread({ id: null }), TypeError);
    assert.equal(result.toResponse().headers.has('x-thread-id'), false);
    assert.equal((await result.toResponse().json()).meta.threadId, null);
    const progress = await Array.fromAsync(stream.events);
    assert.equal(progress[0].threadId, null);
    assert.equal(progress.at(-1).runId, result.runId);
    assert.equal(events.at(-1).runId, result.runId);
    const blocked = await agent.run('hi', { ...config, limits: { tokenBudget: 0 } });
    assert.equal(blocked.finishReason, 'budget_exceeded');
    assert.equal(requests.length, 1);
  });
}

test('a history-free request cannot bypass a revoked grant or opt out of durable execution', async () => {
  const { provider, requests } = setup('workers');

  const agent = createAgent({ provider, tools: {} });
  const denied = await agent.run('hi', { context: async () => null });
  assert.equal(denied.errorCode, 'forbidden');
  assert.equal(denied.threadId, null);
  const storage = { conversations: { load: assert.fail, save: assert.fail, withLock: assert.fail } };
  const stock = tool({
    kind: ToolKind.Action,
    approval: 'not_required',
    description: 'Stock',
    inputSchema: z.object({}),
    execute: () => 1,
  });
  const durable = createAgent({
    provider,
    tools: { stock },
    storage,
    execution: { version: '1' },
  });
  await assert.rejects(durable.pending({}), TypeError);
  await assert.rejects(durable.resume({ interruptId: 'x', approved: true }, {}), TypeError);
  await assert.rejects(durable.run('red', { prior: [] }), TypeError);
  await assert.rejects(durable.handle(new Request('https://app.test'), { threadId: null }), /requires a thread/);
  assert.deepEqual(requests, []);
});

for (const kind of ['workers', 'sdk']) {
  test(kind + ' validates Valibot output before review and returns the transformed value', async () => {
    const v = await import('valibot');
    const { toStandardJsonSchema } = await import('@valibot/to-json-schema');
    const schema = v.pipe(
      v.object({ count: v.pipe(v.number(), v.minValue(1)) }),
      v.transform(({ count }) => ({ remaining: count })),
    );
    const { provider, requests } = setup(kind, { answers: ['{"count":0}', '{"count":6}'] });
    const agent = createAgent({ provider });
    await assert.rejects(agent.run('stock', { output: schema }), /input converter/);
    assert.equal(requests.length, 0);
    const turn = await agent.run('stock', { output: toStandardJsonSchema(schema) });
    assert.equal(turn.finishReason, 'completed');
    assert.deepEqual(turn.output, { remaining: 6 });
    assert.equal(requests.length, 2);
  });
}

test('a rejecting async output transform runs once and fails the run without exposing its exception', async () => {
  const { provider } = setup('sdk', { answers: ['"stock"'] });
  let count = 0;
  const output = z.string().transform(async () => {
    count++;
    throw new Error('private lookup failure');
  });
  const turn = await createAgent({ provider }).run('stock', { output });
  assert.equal(count, 1);
  assert.equal(turn.finishReason, 'error');
  assert.doesNotMatch(await turn.toResponse().text(), /private lookup failure/);
});

test('the same projection round trips through JSON and SSE without reserving business keys', async () => {
  const { createAgentClient } = await import('@agent-inside/core/client');
  const { provider } = setup('sdk', { answers: ['{"count":12}'] });
  const turn = await createAgent({ provider }).run('stock', { output: z.object({ count: z.number() }) });
  assert.equal(turn.finishReason, 'completed');
  for (const data of [null, 0, false, 'ok', [12], { budget: 15000, usage: 'daily', checkpoint: 'restaurant' }]) {
    for (const stream of [true, false]) {
      const client = createAgentClient({
        endpoint: '/stock',
        replySchema: z.unknown(),
        async fetch() {
          const response = turn.toResponse({ serialize: () => data });
          return stream
            ? new Response('event: reply\ndata: ' + (await response.text()) + '\n\n', {
                headers: { 'content-type': 'text/event-stream' },
              })
            : response;
        },
      });
      assert.deepEqual(await client.send('stock'), {
        finishReason: 'completed',
        data,
        meta: { threadId: turn.threadId, usage: { totalTokens: turn.usage.totalTokens } },
      });
    }
  }
});

test('external history is validated before inference and cannot override stored history', async () => {
  const { provider, requests } = setup('workers');
  const agent = createAgent({ provider });
  for (const prior of [null, 'red', ['red'], [['red']], [['red', 'blue', 'green']], [['red', {}]]]) {
    await assert.rejects(agent.run('hi', { prior }), TypeError);
    await assert.rejects(agent.runStreamed('hi', { prior }).result, TypeError);
  }
  const prior = [['Which one?', 'Red']];
  const thread = agent.thread();
  await assert.rejects(thread.run('hi', { prior }), TypeError);
  await assert.rejects(thread.runStreamed('hi', { prior }).result, TypeError);
  await assert.rejects(agent.handle(new Request('https://app.test'), { prior }), TypeError);
  assert.deepEqual(requests, []);
});

test('a shared Workers connection spends only the current run deadline', async t => {
  let now = 0;
  const timeouts = [];
  const { provider } = setup('workers', { timeouts });
  const agent = register({ model: provider });
  t.mock.method(performance, 'now', () => now);
  for (const start of [0, 6000]) {
    now = start;
    const result = await agent.run('hi', {
      limits: { timeoutMs: 5000 },
      onEvent(event) {
        if (event.type === 'stage.completed' && event.stage === 'classify') now += 400;
      },
    });
    assert.equal(result.finishReason, 'completed');
  }
  assert.deepEqual(timeouts, [1800, 4600, 1800, 4600]);
  assert.equal((await agent.run('hi', { limits: { timeoutMs: 500 } })).finishReason, 'cancelled');
  assert.equal(timeouts.length, 4);
});
