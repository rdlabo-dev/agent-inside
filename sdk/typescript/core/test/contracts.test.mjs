import { aiSdk } from '@agent-inside/core/ai-sdk';
import { bindOperation } from '../dist/tools/define.js';
import { createAgent as createScreen } from '@agent-inside/core';

import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolKind } from '@agent-inside/core';
import { fixtureAgent as createAgent } from './runtime-fixture.mjs';
import { tool } from '@agent-inside/core';
import { workersProvider } from '@agent-inside/core/cloudflare';
import { createAgentClient } from '@agent-inside/core/client';
import { localProvider } from '../../../../examples/typescript/support/local-provider.mjs';
import { tools } from '../../../../examples/typescript/support/inventory.mjs';
import { z } from 'zod';

function choice(choice) {
  return { type: 'choice', choice, confidence: 1 };
}
function workers() {
  let first = true;
  return workersProvider(
    {
      async run(model, body) {
        if (body.questions)
          return {
            result: {
              answers: body.questions.difficulty
                ? { difficulty: choice('routine'), read: choice('other') }
                : { review: choice('accept') },
              usage: { input_tokens: 1, output_tokens: 1 },
            },
          };
        const read = body.tools.some(t => t.name === 'stock') && first;
        first = false;
        return {
          status: 'completed',
          output: [
            {
              type: 'function_call',
              name: read ? 'stock' : 'answer_question',
              arguments: JSON.stringify(read ? { sku: 'red' } : { message: 'done' }),
            },
          ],
          usage: { total_tokens: 3 },
        };
      },
    },
    'gw',
  );
}

for (const [name, connect] of Object.entries({ direct: workers, sdk: () => localProvider })) {
  for (const mode of ['agent', 'thread', 'agent stream', 'thread stream']) {
    async function run(agent, options) {
      const runner = mode.startsWith('thread') ? agent.thread({ scope: ['local'] }) : agent;
      if (runner === agent) options = Object.assign(Object.create(options), { scope: ['local'] });
      if (!mode.endsWith('stream')) return runner.run('red', options);
      const { events, result } = runner.runStreamed('red', options);
      let last;
      for await (const event of events) last = event;
      assert.equal(last.type, 'run.completed');
      assert.equal(last.result, await result);
      return result;
    }
    test(name + ' ' + mode + ' reads inherited and non-enumerable options', async () => {
      let calls = 0;
      const stock = tool({
        kind: ToolKind.Read,
        description: 'Stock',
        inputSchema: z.strictObject({ sku: z.string() }),
        execute() {
          calls++;
          return { count: 9 };
        },
      });
      const agent = createAgent({ provider: connect(), tools: { stock } });
      class Restricted {
        get allowedTools() {
          return [];
        }
      }
      await assert.rejects(async () => run(agent, new Restricted()), /allowedTools/);
      assert.equal(calls, 0);
      const capped = Object.defineProperty({}, 'limits', { value: { tokenBudget: 0 } });
      assert.equal((await run(agent, capped)).finishReason, 'budget_exceeded');
      class Exhausted {
        get limits() {
          return { tokenBudget: 0 };
        }
      }
      assert.equal((await run(agent, new Exhausted())).finishReason, 'budget_exceeded');
      assert.equal(calls, 0);
    });
    for (const scenario of ['tool', 'save', 'abort']) {
      test(name + ' ' + mode + ' preserves usage on ' + scenario, async () => {
        let saves = 0,
          reads = 0;
        const controller = new AbortController();
        const conversations = {
          async load() {},
          async save() {
            saves++;
            throw new TypeError('private store error');
          },
        };
        const stock = tool({
          kind: ToolKind.Read,
          description: 'Stock',
          inputSchema: z.strictObject({ sku: z.string() }),
          execute({ sku }) {
            reads++;
            if (scenario === 'tool') throw new TypeError('private tool error');
            if (scenario === 'abort') controller.abort();
            return { sku, count: 7 };
          },
        });
        const agent = createAgent({
          provider: connect(),
          tools: { stock },
          storage: { conversations },
        });
        const turn = await run(agent, { limits: { tokenBudget: 50000 }, signal: controller.signal });
        assert.equal(reads, 1);
        const persistent = mode.startsWith('thread');
        assert.equal(saves, Number(scenario === 'save' && persistent));
        const expected = scenario === 'save' && !persistent ? 'completed' : 'error';
        assert.equal(turn.finishReason, scenario === 'abort' ? 'cancelled' : expected);
        assert.ok(turn.usage.totalTokens > 0);
        assert.ok(turn.trace.length);
        assert.doesNotMatch(await turn.toResponse().text(), /private/);
      });
    }
  }
}

test('browser client receives the public turn report', async () => {
  const agent = createAgent({ provider: localProvider, tools });
  const chat = createAgentClient({
    endpoint: 'https://local.test',
    fetch: async () => (await agent.run('red', { limits: { tokenBudget: 50000 } })).toResponse(),
  });
  const turn = await chat.send('red');
  assert.equal(turn.data.text, 'red: 12 bottles');
  assert.ok(turn.meta.usage.totalTokens > 0);
});

import { actionSdk, lockedStore } from './action-fixture.mjs';

import { tool as portable } from '@agent-inside/core';

function actionWorkers(log) {
  let first = true;
  return workersProvider(
    {
      async run(model, body) {
        log.push(body);
        if (body.questions)
          return {
            result: {
              answers: body.questions.difficulty
                ? { difficulty: choice('routine'), read: choice('other') }
                : { review: choice('accept') },
              usage: { input_tokens: 1, output_tokens: 1 },
            },
          };
        const call = first
          ? { name: 'reserve', arguments: '{"sku":"red"}' }
          : {
              name: 'answer_question',
              arguments: JSON.stringify({
                message: JSON.stringify(body).includes('matching this schema') ? '{"ok":true}' : 'Handled.',
              }),
            };
        first = false;
        return {
          status: 'completed',
          output: [{ type: 'function_call', ...call }],
          usage: { total_tokens: 3 },
        };
      },
    },
    'gw',
  );
}

function testAgentContract(name, connect) {
  for (const resume of [false, true])
    for (const phase of ['approve', 'execute']) {
      test(name + ' reports action failure at ' + phase + ', resume=' + resume, async () => {
        let approvals = 0,
          writes = 0;
        const reserve = portable({
          kind: ToolKind.Action,
          description: 'Reserve',
          inputSchema: z.strictObject({ sku: z.string() }),
          approval: resume ? 'required' : 'not_required',
          preview() {
            if ((!resume || ++approvals > 1) && phase === 'approve') throw Error('private approval error');
            return { summary: 'Reserve red', revision: '1', changes: {} };
          },
          execute() {
            writes++;
            throw Error('private write error');
          },
        });
        const agent = createAgent({
          provider: connect([]),
          tools: { reserve },
          storage: { conversations: lockedStore() },
          execution: { checkpoints: true, version: '1' },
        });
        const thread = agent.thread({ scope: ['owner'] });
        const first = await thread.run('Reserve red');
        const turn = resume ? await thread.resume({ interruptId: first.interrupt.interruptId, approved: true }) : first;
        assert.equal(writes, Number(phase === 'execute'));
        assert.equal(turn.errorCode, 'internal_error');
        assert.equal(
          turn.text,
          phase === 'approve' ? 'Action was not executed.' : 'Action outcome unknown. Check before retrying.',
        );
        assert.equal((await turn.toResponse().json()).message, turn.text);
        assert.equal(turn.trace.find(row => row.stage === 'tool').status, 'failed');
        assert.doesNotMatch(JSON.stringify(turn), /private (approval|write) error/);
      });
    }

  for (const phase of ['reauthorization', 'execution']) {
    test(name + ' catalog failure during ' + phase, async () => {
      let inspected = false,
        writes = 0,
        dispatchedKey;
      const reserve = portable({
        enabled: () => !inspected || phase === 'execution',
        kind: 'action',
        description: 'Reserve',
        inputSchema: z.strictObject({ sku: z.string() }),
        approval: 'not_required',
        preview() {
          inspected = true;
          return { revision: '1', summary: 'Reserve', changes: {} };
        },
        execute(_, { idempotencyKey }) {
          writes++;
          dispatchedKey = idempotencyKey;
          throw Error('response lost');
        },
      });
      const conversations = lockedStore();
      const agent = createAgent({
        provider: connect([]),
        tools: { reserve },
        storage: { conversations },
        execution: { checkpoints: true, version: '1' },
      });
      const turn = await agent.thread({ scope: ['owner'] }).run('Reserve red', {
        context: {},
      });
      assert.equal(inspected, true);
      const { execution } = conversations.rows.values().next().value;
      if (phase === 'reauthorization') {
        assert.equal(writes, 0);
        assert.equal(turn.text, 'Action was not executed.');
        assert.equal(execution, undefined);
      } else {
        assert.equal(writes, 1);
        assert.equal(turn.text, 'Action outcome unknown. Check before retrying.');
        assert.ok(dispatchedKey);
        assert.deepEqual(execution.write, { name: 'reserve', key: dispatchedKey, state: 'claimed' });
      }
    });
  }

  for (const mode of ['projected', 'denied']) {
    test(name + ' action output ' + mode, async () => {
      const log = [],
        saved = new Map();
      let writes = 0,
        projects = 0;
      const reserve = portable({
        kind: ToolKind.Action,
        description: 'Reserve',
        inputSchema: z.strictObject({ sku: z.string() }),
        approval: mode === 'denied' ? 'required' : 'not_required',
        preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
        execute() {
          writes++;
          return { quantity: 7, privateId: 'never-publish' };
        },
        toModelOutput(result) {
          projects++;
          return { remainingStock: result.quantity };
        },
      });
      const observed = [];
      const agent = createAgent({
        provider: connect(log),

        tools: { reserve },
        storage: {
          conversations: {
            async load(key) {
              return saved.get(key);
            },
            async save(key, state) {
              saved.set(key, state);
            },
          },
        },
      });
      const thread = agent.thread({ scope: ['owner'] });
      const options = { onEvent: e => observed.push(e), limits: { tokenBudget: 1000 } };
      const turn = await thread.run('Reserve one', options);
      assert.equal(turn.finishReason, 'completed');
      assert.deepEqual(
        observed.filter(e => e.type === 'tool.completed' && e.name === 'reserve').map(e => e.status),
        [mode === 'denied' ? 'confirmation_required' : 'completed'],
      );
      assert.doesNotMatch(JSON.stringify(observed), /remainingStock|never-publish|public-operation|Reserve one/);
      assert.equal(observed.at(-1).totalTokens, turn.usage.totalTokens);
      assert.equal(turn.text, mode === 'denied' ? 'Confirmation required. No action taken.' : 'Action completed.');
      const next = await thread.runStreamed('Check again', options).result;
      assert.equal(next.finishReason, 'completed');
      assert.equal(writes, mode === 'denied' ? 0 : 1);
      assert.equal(projects, 0);
      assert.deepEqual(JSON.parse([...saved.values()][0]).state.recent, [
        'Reserve one',
        turn.text,
        'Check again',
        next.text,
      ]);
      assert.doesNotMatch(JSON.stringify([log, ...saved.values(), turn, next]), /never-publish|spoofed|privateId/);
    });
  }
}
for (const [name, provider] of Object.entries({ workers: actionWorkers, sdk: actionSdk }))
  testAgentContract(name, provider);

for (const [name, connect] of Object.entries({ direct: workers, sdk: () => localProvider })) {
  test(name + ' rejects misplaced token limits and admission hooks', async () => {
    const options = { provider: connect(), tools };
    const agent = createAgent(options);
    const id = agent.thread().id;
    const admission = { allow: () => false };
    assert.throws(() => agent.thread(admission), TypeError);
    await assert.rejects(agent.run('red', admission), TypeError);
    const inheritedCap = Object.create({ limits: { tokenBudget: 0 } });
    const stopped = await agent.run('red', inheritedCap);
    assert.equal(stopped.finishReason, 'budget_exceeded');
    assert.equal(stopped.usage.totalTokens, 0);
    for (const bad of [
      { allowedTools: [] },
      { limits: { tokenBudget: 0 } },
      { context: {} },
      { signal: AbortSignal.abort() },
      { threadId: id },
    ]) {
      const settings = Object.assign(Object.create(bad), { scope: ['tenant'] });
      assert.throws(() => agent.thread(settings), TypeError);
      assert.throws(() => agent.thread(Object.assign(settings, { id })), TypeError);
      assert.throws(() => createAgent({ ...options, ...bad }), TypeError);
    }
    assert.throws(
      () =>
        createAgent(
          Object.defineProperty({ ...options, limits: { tokenBudget: 10 } }, 'allow', { value: () => false }),
        ),
      TypeError,
    );
  });

  test(name + ' consumes transformed portable input exactly once', async () => {
    let transformed = 0,
      observed;
    const stock = tool({
      kind: ToolKind.Read,
      description: 'Stock',
      inputSchema: z.strictObject({
        sku: z.string().transform(value => {
          transformed++;
          return value.toUpperCase();
        }),
        quantity: z.number().default(1),
      }),
      execute(args) {
        observed = args;
        return { sku: args.sku, count: 2 };
      },
    });
    const agent = createAgent({ provider: connect(), tools: { stock } });
    await agent.run('red');
    assert.deepEqual(observed, { sku: 'RED', quantity: 1 });
    assert.equal(transformed, 1);
  });
}

test('rejects retired screen admission on plain objects and prototypes', () => {
  const retired = { allow: () => false, prepare: assert.fail, schema: z.object({}) };
  for (const request of [retired, Object.create(retired)])
    assert.throws(() => createScreen({ model: workers(), tools: {}, request }), /request/);
});

test('direct threads honor inherited limits and reject misplaced settings', async () => {
  const assistant = createScreen({ model: workers() });
  const thread = assistant.thread();
  const options = Object.create({ limits: { tokenBudget: 0 } });
  assert.equal((await thread.run('red', options)).toResponse().status, 429);
  for (const option of [{ context: {} }, { limits: { tokenBudget: 0 } }, { allowedTools: [] }, { permissions: [] }])
    assert.throws(() => assistant.thread({ scope: ['a'], ...option }), TypeError);
  for (const option of [{ allowedTools: [] }, { permissions: [] }]) {
    await assert.rejects(thread.run('red', option), TypeError);
    await assert.rejects(thread.runStreamed('red', option).result, TypeError);
  }
});

test('HTTP configuration preserves non-enumerable token limits before inference', async () => {
  const config = {
    model: workers(),
    tools: {},
  };
  const capped = Object.defineProperty({}, 'limits', { value: { tokenBudget: 0 } });
  const response = await createScreen(config).handle(
    new Request('https://app.test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'red' }),
    }),
    capped,
  );
  assert.equal(response.status, 429);
});

for (const [name, connect] of Object.entries({ direct: workers, sdk: () => localProvider })) {
  test(name + ' requires all declared business permissions on every invocation', async () => {
    const principal = { userId: 'alice', tenantId: 'shop', scopeId: 'A' };
    const calls = [];
    let canRead = false;
    const { stock } = {
      stock: portable({
        enabled: ctx => ctx.canRead,
        kind: ToolKind.Read,
        description: 'Stock',
        inputSchema: z.strictObject({ sku: z.string() }),
        execute({ sku }, { context }) {
          calls.push(context.scopeId);
          return { sku, count: 3 };
        },
      }),
    };
    const context = () => ({ ...principal, canRead });
    const scope = ['shop', 'alice', 'A'];
    const create = () => createAgent({ provider: connect(), tools: { stock } });
    await create().run('red', { scope, context });
    assert.deepEqual(calls, []);
    canRead = true;
    const result = await create().runStreamed('red', { scope, context }).result;
    assert.equal(result.finishReason, 'completed');
    assert.deepEqual(calls, ['A']);
  });
}

for (const [transport, connect] of Object.entries({ direct: workers, sdk: () => localProvider })) {
  for (const route of ['run', 'runStreamed', 'thread', 'reopen']) {
    test(transport + ' ' + route + ' checks live access before history, tools or billing', async () => {
      const scope = ['shop', 'alice', 'A'];
      const effects = [];
      const context = async () => {
        effects.push('authorize');
        return null;
      };
      const { stock } = {
        stock: portable({
          enabled: true,
          description: 'Stock',
          kind: ToolKind.Read,
          inputSchema: z.object({}),
          execute: () => effects.push('tool'),
        }),
      };
      const storage = {
        conversations: {
          load: async () => effects.push('load'),
          save: async () => effects.push('save'),
        },
      };
      const observed = [];
      const agent = createAgent({
        provider: connect(),
        tools: { stock },
        storage,
      });
      const settings = {
        limits: { tokenBudget: 50000 },
        context,
        onEvent: e => observed.push(e),
      };
      const invoke = {
        run: () => agent.run('red', { scope, ...settings }),
        runStreamed: () => agent.runStreamed('red', { scope, ...settings }).result,
        thread: () => agent.thread({ scope }).run('red', settings),
        reopen: () => agent.thread({ id: crypto.randomUUID(), scope }).runStreamed('red', settings).result,
      };
      const turn = await invoke[route]();
      assert.deepEqual(
        observed.map(e => e.type),
        ['run.started', 'run.completed'],
      );
      assert.equal(observed.at(-1).errorCode, 'forbidden');
      assert.equal(observed.at(-1).totalTokens, 0);
      assert.deepEqual(effects, ['authorize']);
      assert.equal(turn.errorCode, 'forbidden');
      assert.deepEqual(turn.usage.calls, []);
      assert.equal(turn.usage.totalTokens, 0);
      assert.equal(turn.toResponse().status, 403);
    });
  }
}

for (const [name, connect] of Object.entries({ direct: workers, sdk: () => localProvider })) {
  test(name + ' observation cannot alter dispatch, billing, persistence or the result', async () => {
    async function execute(observe) {
      const events = [],
        effects = [];
      const stock = tool({
        kind: ToolKind.Read,
        description: 'Stock',
        inputSchema: z.object({ sku: z.string() }),
        execute({ sku }) {
          effects.push(sku);
          return { count: 9, private: 'sensitive-data' };
        },
      });
      const agent = createAgent({
        provider: connect(),
        tools: { stock },
        storage: {
          conversations: {
            async load() {
              effects.push('load');
            },
            async save() {
              effects.push('save');
            },
          },
        },
      });
      const stream = agent.thread({ scope: ['sensitive-scope'] }).runStreamed('red', {
        limits: { tokenBudget: 1000 },
        onEvent: observe
          ? e => {
              events.push(e);
              if (e.type === 'run.completed') effects.push('end');
              if (e.type === 'tool.started') return Promise.reject(new Error('logger'));
              throw new Error('logger');
            }
          : undefined,
      });

      const turn = await stream.result;
      const received = await Array.fromAsync(stream.events);
      if (observe) {
        assert.equal(turn.finishReason, 'completed');
        assert.equal(events.at(-1).status, turn.finishReason);
        assert.equal(events.at(-1).errorCode, turn.errorCode);
        assert.deepEqual(effects, ['load', 'red', 'save', 'end']);
        assert.equal(new Set(events.map(e => e.runId)).size, 1);
        assert.ok(events.every(e => Object.isFrozen(e) && e.runId === received[0].runId));
        assert.deepEqual(
          events.map(e => e.sequence),
          events.map((_, i) => i + 1),
        );
        assert.ok(events.every(e => typeof e.runId === 'string' && Number.isSafeInteger(e.timestamp)));
        assert.deepEqual(
          events.filter(e => e.type === 'usage.recorded').map(e => e.entry),
          turn.usage.entries,
        );
        assert.deepEqual(events.filter(e => e.type !== 'usage.recorded').slice(1, -1), received.slice(1, -1));
        assert.deepEqual(
          received.map(e => e.sequence),
          events.filter(e => e.type !== 'usage.recorded').map(e => e.sequence),
        );
        assert.equal(events.at(-1).status, turn.finishReason);
        assert.equal(events.at(-1).totalTokens, turn.usage.totalTokens);
        assert.doesNotMatch(JSON.stringify(events), /sensitive|"red"|threadId|"args"|"turn"|"text"/);
        assert.ok(turn.trace.every(e => e.runId === events[0].runId && e.durationMs >= 0));
        assert.equal(new Set(turn.trace.map(e => e.stepId)).size, turn.trace.length);
        const reviews = events.filter(e => e.type === 'review.completed');
        assert.ok(reviews.length);
        for (const e of reviews) {
          const target = turn.trace.find(row => row.stepId === e.targetStepId);
          assert.equal(target.stage, 'generate');
          assert.equal(target.verdict, e.verdict);
          assert.equal(turn.trace.find(row => row.stepId === e.stepId).targetStepId, e.targetStepId);
        }
        for (const e of events.filter(e => e.type === 'tool.started' || e.type === 'stage.started')) {
          const ends = events.filter(
            other => other.stepId === e.stepId && other.type === e.type.replace('started', 'completed'),
          );
          assert.equal(ends.length, 1);
          assert.ok(ends[0].durationMs >= 0);
        }
      }
      const entries = turn.usage.entries.map(({ id, runId, ...record }, index) => {
        assert.equal(runId, turn.runId);
        assert.equal(id, runId + '/' + (index + 1));
        return record;
      });
      return {
        text: turn.text,
        usage: { ...turn.usage, entries },
        effects: effects.filter(x => x !== 'end'),
      };
    }
    assert.deepEqual(await execute(true), await execute(false));
  });
  test(name + ' failed persistence, budget denial and cancellation close distinct runs once', async () => {
    const events = [];
    const agent = createAgent({
      provider: connect(),
      tools,

      storage: {
        conversations: {
          async load() {},
          async save() {
            throw new Error('private');
          },
        },
      },
    });
    const turns = [
      await agent.thread({ scope: ['local'] }).run('red', { onEvent: e => events.push(e) }),
      await agent.run('red', { onEvent: e => events.push(e), scope: ['local'], limits: { tokenBudget: 0 } }),
      await agent.run('red', { onEvent: e => events.push(e), scope: ['local'], signal: AbortSignal.abort() }),
    ];
    const ends = events.filter(e => e.type === 'run.completed');
    assert.deepEqual(
      ends.map(e => e.status),
      ['error', 'budget_exceeded', 'cancelled'],
    );
    assert.deepEqual(
      ends.map(e => [e.status, e.errorCode]),
      turns.map(t => [t.finishReason, t.errorCode]),
    );
    assert.equal(new Set(ends.map(e => e.runId)).size, 3);
    assert.deepEqual(
      ends.map(e => e.totalTokens),
      turns.map(t => t.usage.totalTokens),
    );
    assert.ok(ends[0].totalTokens > 0);
    assert.doesNotMatch(JSON.stringify(events), /private/);
  });
}
test('screen observes execution only after HTTP admission', async () => {
  const events = [];
  const screen = createScreen({ model: workers(), tools: {} });
  await assert.rejects(screen.handle(new Request('https://app.test/'), { onEvent: true }), /observer/);
  const options = { onEvent: e => events.push(e) };
  await screen.handle(new Request('https://app.test/'), options);
  assert.equal(events.length, 0);
  const response = await screen.handle(
    new Request('https://app.test/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'private' }),
    }),
    options,
  );
  assert.equal(response.status, 200);
  assert.equal(events[0].type, 'run.started');
  assert.equal(events.at(-1).type, 'run.completed');
  assert.doesNotMatch(JSON.stringify(events), /private/);
});

for (const failure of ['classify', 'review', 'abort', 'invalid usage']) {
  test('a ' + failure + ' interruption leaves matching stage events and trace rows', async () => {
    const events = [];
    const controller = new AbortController();
    const agent = createAgent({
      provider: {
        ...localProvider,
        async jev(input) {
          if ((input.questions.difficulty ? 'classify' : 'review') === failure) throw Error('sensitive');
          if (input.questions.review && failure === 'invalid usage') return { tokens: -1, answers: {} };
          return localProvider.jev(input);
        },
      },
      tools,
    });
    const turn = await agent.run('red', {
      signal: controller.signal,
      onEvent(e) {
        events.push(e);
        if (e.type === 'stage.started' && failure === 'abort') controller.abort();
      },
    });

    const end = events.findLast(e => e.type === 'stage.completed');
    assert.equal(end.status, failure === 'abort' ? 'cancelled' : 'failed');
    assert.equal(turn.trace.find(e => e.stepId === end.stepId).status, end.status);
    assert.equal(events.at(-1).status, turn.finishReason);
    assert.doesNotMatch(JSON.stringify(events), /sensitive/);
    if (failure === 'review' || failure === 'invalid usage') {
      const review = events.find(e => e.type === 'review.completed');
      assert.equal(review.verdict, 'unavailable');
      assert.equal(review.targetStepId, turn.trace.find(e => e.stage === 'generate').stepId);
      assert.equal(review.stepId, end.stepId);
      assert.equal(turn.trace.find(e => e.stepId === end.stepId).targetStepId, review.targetStepId);
    }
  });
}

for (const [name, connect] of Object.entries({ direct: actionWorkers, sdk: actionSdk })) {
  test(name + ' binds the action schema once even with resume enabled', () => {
    let defaults = 0;
    const reserve = portable({
      kind: ToolKind.Action,
      description: 'Reserve',
      inputSchema: z.object({ sku: z.string().default(() => String(++defaults)) }),
      approval: 'required',
      preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
      execute() {},
    });
    createAgent({
      provider: connect([]),
      tools: { reserve },
      execution: { version: '1' },
      storage: { conversations: lockedStore() },
    });
    assert.equal(defaults, 1);
  });

  function interruptFixture(checkpoints = false) {
    const log = [],
      writes = [],
      events = [],
      conversations = lockedStore();
    let current = 'v1';
    const reserve = portable({
      kind: ToolKind.Action,
      description: 'reserve',
      inputSchema: z.object({ sku: z.string() }),
      approval: 'required',
      preview: ({ sku }) => ({ summary: 'Reserve ' + sku, revision: current, changes: {} }),
      execute(args, ctx) {
        writes.push({ args, key: ctx.idempotencyKey, version: ctx.expectedVersion });
        return { secret: 1 };
      },
    });
    function create() {
      const provider = connect(log);
      const model = name === 'sdk' ? aiSdk(provider) : provider;
      return createScreen({ model: model, tools: { reserve } }).threads(
        { conversations },
        { version: '1', checkpoints },
      );
    }
    const scope = ['tenant', 'owner'];
    const thread = create().thread({ scope });
    return {
      thread,
      log,
      writes,
      events,
      conversations,
      change() {
        current = 'v2';
      },
      reopen: (owner = scope) => create().thread({ id: thread.id, scope: owner }),
    };
  }
  test(name + ' finishes a checkpointed approval without spending an answer budget', async () => {
    const { thread, writes, log } = interruptFixture(true);
    const limitTokens = 50000;
    const first = await thread.run('reserve red', { limits: { tokenBudget: limitTokens } });
    assert.equal(first.finishReason, 'interrupted');
    const calls = log.length;
    const decision = { interruptId: first.interrupt.interruptId, approved: true };
    const result = await thread.resume(decision, { limits: { tokenBudget: 0 } });
    assert.equal(result.finishReason, 'completed');
    assert.equal(result.text, 'Action completed.');
    assert.equal(result.usage.totalTokens, 0);
    assert.equal(log.length, calls);
    assert.equal(writes.length, 1);
    assert.deepEqual(
      result.usage.entries.map(e => e.metric),
      ['tool.dispatch'],
    );
    assert.deepEqual(
      result.trace.map(e => [e.stage, e.name, e.status]),
      [['tool', 'reserve', 'completed']],
    );
    assert.equal(
      (await thread.recover(first.runId, { limits: { tokenBudget: limitTokens } })).errorCode,
      'thread_conflict',
    );
    assert.equal(writes.length, 1);
  });

  test(name + ' pauses a reviewed action and resumes once without model reselection', async () => {
    const { thread, log, writes, events, reopen } = interruptFixture();
    const result = await thread.runStreamed('reserve red', { onEvent: e => events.push(e) }).result;
    assert.equal(result.finishReason, 'interrupted');
    assert.equal(result.interrupt.summary, 'Reserve red');
    assert.equal(events.at(-1).status, 'interrupted');
    assert.equal(events.at(-1).totalTokens, result.usage.totalTokens);
    assert.ok(result.usage.totalTokens > 0);
    assert.equal(writes.length, 0);
    const wire = await result.toResponse().json();
    assert.deepEqual(wire.meta.interrupt, result.interrupt);
    const structured = createAgentClient({
      endpoint: '/reserve',
      replySchema: z.object({ text: z.string() }),
      fetch: async () => result.toResponse(),
    });
    const confirmation = await structured.send('reserve');
    assert.equal(confirmation.finishReason, 'interrupted');
    assert.deepEqual(confirmation.interrupt, result.interrupt);
    assert.equal(confirmation.meta.threadId, result.threadId);
    assert.ok(!('data' in confirmation));
    assert.doesNotMatch(JSON.stringify(events), /Reserve red|interruptId/);
    for (const sse of [false, true]) {
      const client = createAgentClient({
        endpoint: 'https://app.test',
        fetch: async () =>
          sse
            ? new Response('event: reply\ndata: ' + JSON.stringify(wire) + '\n\n', {
                headers: { 'content-type': 'text/event-stream' },
              })
            : result.toResponse(),
      });
      assert.deepEqual((await client.send('reserve')).interrupt, result.interrupt);
    }
    assert.ok(result.usage.calls.some(call => call.stage === 'generate' && call.tokens > 0));
    const before = log.length;
    assert.equal((await thread.run('reserve')).errorCode, 'thread_conflict');
    const decision = { interruptId: result.interrupt.interruptId, approved: true };
    assert.throws(() => thread.resume({ ...decision, args: { sku: 'blue' } }));
    assert.equal((await reopen(['other']).resume(decision)).errorCode, 'thread_not_found');
    const confirmed = await Promise.all([reopen().resume(decision), thread.resume(decision)]);
    for (const turn of confirmed) {
      assert.equal(turn.finishReason, 'completed');
      assert.equal(turn.usage.totalTokens, 0);
      assert.doesNotMatch(JSON.stringify(turn), /secret/);
    }
    assert.equal(log.length, before);
    assert.deepEqual(writes, [{ args: { sku: 'red' }, key: decision.interruptId, version: 'v1' }]);
  });
  for (const phase of ['pending', 'claimed']) {
    test(name + ' protects ' + phase + ' commands from another agent sharing the same store', async () => {
      const { thread, conversations } = interruptFixture();
      await thread.run('reserve');
      const command = conversations.rows.values().next().value.interrupt;
      if (phase === 'claimed') {
        const { name, version, interruptId } = command;
        conversations.rows.values().next().value.interrupt = { name, version, interruptId, state: phase };
      }
      const expected = structuredClone(conversations.rows.values().next().value.interrupt);
      const owner = { scope: ['tenant', 'owner'] };
      const other = createScreen({ model: workers() })
        .threads({ conversations })
        .thread({ id: thread.id, ...owner });
      assert.equal((await other.run('overwrite')).errorCode, 'thread_not_found');
      const same = createScreen({
        model: workers(),
        tools: {
          reserve: tool({
            kind: ToolKind.Read,
            description: 'Reserve',
            inputSchema: z.object({}),
            execute: assert.fail,
          }),
        },
      })
        .threads({ conversations })
        .thread({ id: thread.id, ...owner });
      assert.equal((await same.run('overwrite')).errorCode, 'thread_conflict');
      assert.deepEqual(conversations.rows.values().next().value.interrupt, expected);
    });
  }
  test(name + ' retains charges if interrupt persistence fails', async () => {
    const { thread, events, conversations, writes } = interruptFixture();
    conversations.save = async () => {
      throw Error('offline');
    };
    const turn = await thread.run('reserve', { onEvent: e => events.push(e), limits: { tokenBudget: 10000 } });
    assert.equal(turn.finishReason, 'error');
    assert.ok(turn.usage.totalTokens > 0);
    assert.equal(events.at(-1).totalTokens, turn.usage.totalTokens);
    assert.ok(turn.trace.length);
    assert.equal(writes.length, 0);
  });
  test(name + ' cancels safely before entering the claimed action', async () => {
    const { thread, writes, conversations } = interruptFixture();
    const { interrupt } = await thread.run('reserve');
    const controller = new AbortController();
    const save = conversations.save;
    conversations.save = async (key, value) => {
      await save(key, value);
      if (JSON.parse(value).state.interrupt.state === 'claimed') controller.abort();
    };
    const turn = await thread.resume(
      { interruptId: interrupt.interruptId, approved: true },
      { signal: controller.signal },
    );
    assert.equal(turn.finishReason, 'cancelled');
    assert.equal(turn.trace.find(e => e.stage === 'tool')?.status, 'cancelled');
    assert.equal(turn.text, 'Action was not executed.');
    assert.equal(conversations.rows.values().next().value.interrupt.state, 'invalidated');
    assert.equal(writes.length, 0);
  });
  test(name + ' validates a host receipt without generating a draft', async () => {
    const log = [];
    let writes = 0;
    const reserve = portable({
      kind: ToolKind.Action,
      description: 'Reserve',
      inputSchema: z.object({ sku: z.string() }),
      approval: 'not_required',
      execute: () => ++writes,
      reply: count => JSON.stringify({ count }),
    });
    const agent = createAgent({ provider: connect(log), tools: { reserve } });
    const turn = await agent.run('reserve', { output: z.object({ count: z.number() }) });
    assert.equal(writes, 1);
    assert.deepEqual(turn.output, { count: 1 });
    const controller = new AbortController();
    const aborted = await createAgent({ provider: connect([]), tools: { reserve } }).run('reserve', {
      signal: controller.signal,
      output: z.object({ count: z.number() }).refine(async () => {
        controller.abort();
        return true;
      }),
    });
    assert.equal(aborted.finishReason, 'cancelled');
    assert.equal(aborted.text, 'Action completed.');
  });
  for (const mode of ['decline', 'stale', 'expired', 'lost receipt']) {
    test(name + ' stops replay after ' + mode, async () => {
      const { thread, writes, conversations, change } = interruptFixture();
      const { interrupt } = await thread.run('reserve');
      const decision = { interruptId: interrupt.interruptId, approved: mode !== 'decline' };
      if (mode === 'stale') change();
      if (mode === 'expired') conversations.rows.values().next().value.interrupt.expiresAt = 0;
      if (mode === 'lost receipt') {
        const save = conversations.save;
        conversations.save = async (key, value) => {
          if (JSON.parse(value).state.interrupt.state === 'completed') throw Error('offline');
          await save(key, value);
        };
      }
      const first = await thread.resume(decision);
      assert.equal(first.finishReason, mode === 'decline' ? 'completed' : mode === 'stale' ? 'interrupted' : 'error');
      assert.equal((await thread.resume({ ...decision, approved: true })).finishReason, 'error');
      if (mode === 'lost receipt') assert.equal((await thread.run('reserve')).errorCode, 'thread_conflict');
      assert.equal(writes.length, mode === 'lost receipt' ? 1 : 0);
    });
  }
}

for (const [name, connect] of Object.entries({ sdk: actionSdk, direct: actionWorkers })) {
  test(
    name + ' confirmation requires live membership and binds the original owner and permission version',
    async () => {
      const conversations = lockedStore();
      const principal = { tenantId: 'shop', userId: 'alice', scopeId: 'A' };
      let writes = 0,
        active = true,
        credentialVersion = 'v1',
        accessVersion = '1';
      const context = async () => (active ? { owner: principal } : null);
      const owner = (user = principal.userId) => ({
        scope: [principal.tenantId, user, principal.scopeId, credentialVersion, accessVersion],
      });
      const { reserve } = {
        reserve: portable({
          enabled: true,
          kind: ToolKind.Action,
          description: 'Reserve',
          inputSchema: z.object({ sku: z.string().transform(value => value + '!') }),
          approval: 'required',
          preview: args => ({ summary: args.sku, revision: 'stock1', changes: {} }),
          execute(args, { context }) {
            assert.equal(args.sku, 'red!');
            assert.equal(context.owner.userId, 'alice');
            writes++;
          },
        }),
      };
      const agent = createAgent({
        tools: { reserve },
        provider: connect([]),
        storage: { conversations },
        execution: { version: 'v1' },
      });
      const thread = agent.thread(owner());
      const first = await thread.run('reserve', { context });
      assert.equal(first.finishReason, 'interrupted');
      const input = { interruptId: first.interrupt.interruptId, approved: true };
      active = false;
      assert.equal(
        (await agent.thread({ id: thread.id, ...owner() }).resume(input, { context })).errorCode,
        'forbidden',
      );
      active = true;
      credentialVersion = 'v2';
      assert.equal(
        (await agent.thread({ id: thread.id, ...owner() }).resume(input, { context })).errorCode,
        'thread_not_found',
      );
      credentialVersion = 'v1';
      accessVersion = '2';
      assert.equal(
        (await agent.thread({ id: thread.id, ...owner() }).resume(input, { context })).errorCode,
        'thread_not_found',
      );
      accessVersion = '1';
      assert.equal(
        (await agent.thread({ id: thread.id, ...owner('bob') }).resume(input, { context })).errorCode,
        'thread_not_found',
      );
      assert.equal(writes, 0);
      const result = await agent.thread({ id: thread.id, ...owner() }).resume(input, { context });
      assert.equal(result.finishReason, 'completed');
      assert.equal(writes, 1);
    },
  );
}

test('direct approval needs no model output capability', async () => {
  let writes = 0;
  const reserve = portable({
    kind: ToolKind.Action,
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    approval: 'required',
    preview: () => ({ summary: 'red', revision: '1', changes: {} }),
    execute: () => ++writes,
  });
  const agent = createAgent({
    provider: Object.assign(actionWorkers([]), { supportsMaxOutputTokens: false }),
    tools: { reserve },
    storage: { conversations: lockedStore() },
    execution: { version: '1', checkpoints: true },
  });
  const thread = agent.thread({ scope: ['tenant'] });
  const turn = await thread.run('Reserve red');
  const input = { interruptId: turn.interrupt.interruptId, approved: true };
  const confirmed = await thread.resume(input, { limits: { maxOutputTokens: 20 } });
  assert.equal(confirmed.finishReason, 'completed');
  assert.equal(confirmed.usage.totalTokens, 0);
  assert.equal(writes, 1);
});

test('direct applies steering before dispatch exactly once', async () => {
  const log = [];
  const reserve = portable({
    kind: ToolKind.Action,
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    approval: 'not_required',
    execute: () => 1,
  });
  const agent = createAgent({ provider: actionWorkers(log), tools: { reserve } });
  const execution = agent.runStreamed('reserve');
  assert.equal(execution.steer('Reply in French'), true);
  assert.equal((await execution.result).finishReason, 'completed');
  const requests = log.filter(body => body.input && body.tools);
  assert.equal(requests.length, 1);
  for (const body of requests) assert.equal(body.input.filter(row => row.content === 'Reply in French').length, 1);
});

test('standalone reads preserve native return values for synchronous and asynchronous handlers', async () => {
  for (const value of [{ date: new Date(0), missing: undefined }, { toJSON: () => ({ public: true }) }]) {
    for (const execute of [() => value, async () => value]) {
      const read = bindOperation({
        kind: 'read',
        name: 'stock',
        description: 'Read inventory',
        inputSchema: z.strictObject({}),
        execute,
      });
      assert.equal(await read.read({ name: 'stock', args: {} }), value);
    }
  }
});
