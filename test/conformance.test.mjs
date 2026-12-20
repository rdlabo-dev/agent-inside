import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { ToolKind, tool } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core';
import { aiSdk } from '@agent-inside/core/ai-sdk';
import { workersProvider } from '@agent-inside/core/cloudflare';
import { openRouter } from '@agent-inside/core/openrouter';
import { createMcpServer } from '@agent-inside/mcp';
import { connect, localAuth } from '../examples/typescript/support/local-auth.mjs';
import { actionSdk, lockedStore } from '../sdk/typescript/core/test/action-fixture.mjs';
import { z } from 'zod';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { offlineProvider } from '../examples/typescript/support/local-provider.mjs';
const contract = JSON.parse(readFileSync(new URL('fixtures/stock.v1.json', import.meta.url)));
assert.equal(contract.schemaVersion, 1);
assert.ok(contract.cases.length > 0);
for (const scenario of contract.cases) assert.ok([0, 1].includes(scenario.expectedCalls));
function check(schema) {
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required.slice().sort(), ['quantity', 'sku']);
  for (const [key, rules] of Object.entries(contract.properties))
    for (const [rule, value] of Object.entries(rules))
      assert.equal(schema.properties[key][rule], value, key + ' ' + rule);
}
function choice(choice) {
  return { type: 'choice', choice, confidence: 1 };
}
function answers(q) {
  return q.difficulty ? { difficulty: choice('routine'), read: choice('other') } : { review: choice('accept') };
}
for (const channel of ['workers', 'openrouter', 'sdk', 'mcp'])
  test(channel + ' stock v1 input and execution contract', async t => {
    const auth = localAuth(async () => ({
      context: ({ scopes }) => ({ canRead: scopes.includes('inventory.read') }),
      canIssueTokens: true,
      scopes: ['inventory.read'],
      accessVersion: '1',
    }));
    const calls = [];
    const tools = {
      stock: tool({
        enabled: ctx => ctx?.canRead ?? channel !== 'mcp',
        kind: ToolKind.Read,
        description: 'Stock',
        inputSchema: z.strictObject({
          sku: z.string().max(50),
          quantity: z.number().int().min(1).max(100),
        }),
        execute(args) {
          calls.push(args);
          return { stock: 12 };
        },
      }),
    };
    let schema, input, feedback;
    const sdk = actionSdk([]);
    sdk.jev = async ({ questions }) => ({ answers: answers(questions), tokens: 1 });
    sdk.models.routine.doGenerate = async q => {
      if (schema) {
        feedback = q.prompt;
        return {
          content: [{ type: 'text', text: '12' }],
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      }
      schema = q.tools.find(t => t.name === 'stock').inputSchema;
      return {
        content: [{ type: 'tool-call', toolName: 'stock', toolCallId: 'lookup', input: JSON.stringify(input) }],
        finishReason: { unified: 'tool-calls' },
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    };
    const workers = workersProvider(
      {
        async run(_, q) {
          if (q.questions)
            return {
              result: { answers: answers(q.questions), usage: { input_tokens: 1, output_tokens: 1 } },
            };
          if (schema) {
            feedback = q.input;
            return {
              status: 'completed',
              usage: { total_tokens: 2 },
              output: [{ type: 'function_call', name: 'answer_question', arguments: '{"message":"12"}' }],
            };
          }
          schema = q.tools.find(t => t.name === 'stock').parameters;
          return {
            status: 'completed',
            usage: { total_tokens: 2 },
            output: [{ type: 'function_call', name: 'stock', arguments: JSON.stringify(input) }],
          };
        },
      },
      'gw',
    );
    if (channel === 'openrouter')
      t.mock.method(globalThis, 'fetch', async (url, init) => {
        const req = new Request(url, init);
        if (req.method === 'GET') return Response.json({ data: [] });
        const q = await req.json();
        if (q.questions)
          return Response.json({
            model: q.model,
            answers: answers(q.questions),
            usage: { input_tokens: 1, output_tokens: 1 },
          });
        if (schema) {
          feedback = q.messages;
          return Response.json({
            id: 'done',
            model: q.model,
            created: 123,
            choices: [{ index: 0, message: { role: 'assistant', content: '12' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 },
          });
        }
        schema = q.tools.find(t => t.function.name === 'stock').function.parameters;
        return Response.json({
          id: 'chat',
          model: q.model,
          created: 123,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'lookup',
                    type: 'function',
                    function: { name: 'stock', arguments: JSON.stringify(input) },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 },
        });
      });
    const client =
      channel === 'mcp'
        ? await connect(createMcpServer({ name: 'inventory', version: '1', tools, auth }), auth, ['inventory.read'])
        : undefined;
    if (client) {
      t.after(() => client.close());
      check((await client.listTools()).tools[0].inputSchema);
    }
    const provider = channel === 'workers' ? workers : channel === 'openrouter' ? openRouter('offline') : sdk;
    const agent = client
      ? undefined
      : createAgent({ model: channel === 'workers' ? provider : aiSdk(provider), tools });
    for (const scenario of contract.cases) {
      input = scenario.input;
      calls.length = 0;
      schema = undefined;
      feedback = undefined;
      if (client) {
        const result = await client.callTool({ name: contract.tool, arguments: input });
        if (scenario.expectedCalls) assert.deepEqual(result.structuredContent, { stock: 12 });
        else assert.equal(result.isError, true);
      } else {
        const turn = await agent.run('check', { limits: { maxSteps: 2 }, scope: ['shop', 'alice'], context: {} });
        assert.ok(schema, JSON.stringify(turn));
        check(schema);
        if (scenario.expectedCalls) {
          assert.equal(turn.finishReason, 'completed');
          assert.match(JSON.stringify(feedback).replaceAll('\\', ''), /"stock":12/);
        } else assert.notEqual(turn.errorCode, 'internal_error');
      }
      assert.deepEqual(calls, scenario.expectedCalls ? [input] : [], JSON.stringify(input));
    }
  });

const approval = JSON.parse(readFileSync(new URL('fixtures/tool-contract/approval.v1.json', import.meta.url)));
assert.equal(approval.schemaVersion, 1);
for (const channel of ['sdk', 'workers'])
  describe(channel + ' reservation', () => {
    function reservationProvider(log = []) {
      if (channel === 'sdk') return actionSdk(log, approval.input, approval.tool);
      return workersProvider(
        {
          async run(_, q) {
            log.push(q);
            if (q.questions)
              return {
                result: { answers: answers(q.questions), usage: { input_tokens: 1, output_tokens: 1 } },
              };
            return {
              status: 'completed',
              usage: { total_tokens: 2 },
              output: [{ type: 'function_call', name: approval.tool, arguments: JSON.stringify(approval.input) }],
            };
          },
        },
        'gw',
      );
    }

    test('approval and lost-response recovery allow fresh per-run token limits', async t => {
      const db = new DatabaseSync(':memory:');
      t.after(() => db.close());
      db.exec('CREATE TABLE reservations(id TEXT PRIMARY KEY, guests INTEGER, revision TEXT, receipt TEXT UNIQUE)');
      db.prepare('INSERT INTO reservations VALUES (?, ?, ?, NULL)').run(
        approval.input.reservationId,
        approval.initialPreview.changes.guests.before,
        approval.initialPreview.revision,
      );
      const log = [],
        writes = [],
        lookups = [];
      const storage = { conversations: lockedStore() };
      const action = tool({
        enabled: true,
        kind: 'action',
        description: 'Update reservation',
        inputSchema: z.strictObject({ reservationId: z.string(), guests: z.number().int() }),
        approval: 'required',
        preview: () => approval.initialPreview,
        execute({ reservationId, guests }, { expectedVersion, idempotencyKey }) {
          writes.push(idempotencyKey);
          db.prepare(
            "UPDATE reservations SET guests=?, revision='v2', receipt=? WHERE id=? AND revision=? AND receipt IS NULL",
          ).run(guests, idempotencyKey, reservationId, expectedVersion);
          throw Error('Lost response after commit');
        },
        reconcile({ idempotencyKey }) {
          lookups.push(idempotencyKey);
          return db.prepare('SELECT 1 FROM reservations WHERE receipt=?').get(idempotencyKey) ? 'completed' : 'unknown';
        },
      });

      function agent() {
        const tools = { [approval.tool]: action };
        return createAgent({
          model: channel === 'workers' ? reservationProvider(log) : aiSdk(reservationProvider(log)),
          tools,
        }).threads(storage, { version: '1' });
      }
      const owner = { scope: ['restaurant', 'staff'] };
      const configured = agent();
      const thread = configured.thread(owner);
      const first = await thread.run('Update reservation 123', { limits: { tokenBudget: 50000 } });
      assert.equal(first.finishReason, 'interrupted');
      const decision = { interruptId: first.interrupt.interruptId, approved: true };
      const resume = limitTokens =>
        agent()
          .thread({ id: thread.id, ...owner })
          .resume(decision, { limits: { tokenBudget: limitTokens } });
      const calls = log.length;
      assert.deepEqual(writes, []);
      await resume(100);
      assert.equal(
        db.prepare('SELECT guests FROM reservations WHERE receipt=?').get(decision.interruptId)?.guests,
        approval.input.guests,
      );
      assert.deepEqual(lookups, []);
      for (const result of await Promise.all([resume(0), resume(1)])) assert.equal(result.text, 'Action completed.');
      assert.deepEqual(writes, [decision.interruptId]);
      assert.deepEqual(lookups, [decision.interruptId]);
      assert.equal(log.length, calls);
    });

    for (const checkpoints of [false, true]) {
      test('contract change with an unchanged preview rejects prior consent, checkpoints=' + checkpoints, async () => {
        const { before, after, errorCode, writeCount } = approval.contractChange;
        const storage = { conversations: lockedStore() };
        const scope = ['restaurant', 'staff'];
        let writes = 0;
        const action = tool({
          kind: ToolKind.Action,
          description: 'Change reservation',
          inputSchema: z.strictObject({ reservationId: z.string(), guests: z.int() }),
          preview: () => approval.initialPreview,
          approval: 'required',
          execute() {
            writes++;
            return 'Saved';
          },
        });
        function connect(version) {
          const provider = reservationProvider();
          return createAgent({
            model: channel === 'workers' ? provider : aiSdk(provider),
            tools: { [approval.tool]: action },
          }).threads(storage, { version, ...(checkpoints && { checkpoints }) });
        }
        const first = connect(before).thread({ scope });
        const { interrupt } = await first.run('Update reservation 123');
        const resumed = connect(after).thread({ id: first.id, scope });
        const result = await resumed.resume({ interruptId: interrupt.interruptId, approved: true });
        assert.equal(writes, writeCount);
        assert.equal(result.errorCode, errorCode);
        const cancelled = await resumed.resume({ interruptId: interrupt.interruptId, approved: false });
        assert.equal(cancelled.finishReason, 'completed');
        const next = await resumed.run('Update reservation 123');
        assert.equal(next.finishReason, 'interrupted');
        assert.notEqual(next.interrupt.interruptId, interrupt.interruptId);
        assert.equal(writes, writeCount);
      });
    }

    for (const scenario of approval.cases) {
      const { id, resumedPreview, expected } = scenario;
      test(id + ' ' + scenario.scenario + ' approval and write counts', async () => {
        const provider = reservationProvider();
        let current = approval.initialPreview;
        let executionCount = 0;
        let writeCount = 0;
        let receivedVersion, receivedInput;
        const action = tool({
          enabled: true,
          kind: 'action',
          description: 'Update reservation',
          inputSchema: z.strictObject({ reservationId: z.string(), guests: z.number().int() }),
          approval: 'required',
          preview: () => current,
          execute(input, { expectedVersion }) {
            executionCount++;
            receivedVersion = expectedVersion;
            receivedInput = input;
            if (expectedVersion !== (scenario.versionAtWrite ?? current.revision)) {
              current = { ...current, revision: scenario.versionAtWrite };
              return { status: 'version_conflict' };
            }
            writeCount++;
            return 'Updated';
          },
        });
        const agent = createAgent({
          model: channel === 'workers' ? provider : aiSdk(provider),
          tools: { [approval.tool]: action },
        }).threads({ conversations: lockedStore() }, { version: '1', checkpoints: true });
        const scope = ['restaurant', 'staff'];
        const thread = agent.thread({ scope });
        function checkInterrupt(interrupt) {
          assert.equal(interrupt.summary, current.summary);
          assert.deepEqual(interrupt.changes, current.changes);
          assert.deepEqual(interrupt.warnings, current.warnings);
          assert.ok(!('revision' in interrupt || 'idempotencyKey' in interrupt));
        }
        const first = await thread.run('Update reservation 123');
        assert.equal(first.finishReason, 'interrupted');
        checkInterrupt(first.interrupt);
        assert.equal(executionCount, 0);
        current = resumedPreview;
        const resumed = agent.thread({ id: thread.id, scope });
        const decision = { interruptId: first.interrupt.interruptId, approved: true };
        const second = await resumed.resume(decision);
        if (expected.requiresNewApproval) {
          assert.equal(second.finishReason, 'interrupted');
          checkInterrupt(second.interrupt);
          assert.notEqual(second.interrupt.interruptId, decision.interruptId);
          assert.equal((await resumed.resume(decision)).finishReason, 'error');
        } else {
          assert.equal(second.finishReason, 'completed');
        }
        assert.equal(executionCount, expected.executionCount);
        assert.equal(writeCount, expected.writeCount);
        if (executionCount) {
          assert.equal(receivedVersion, approval.initialPreview.revision);
          assert.deepEqual(receivedInput, approval.input);
        }
        if (expected.requiresNewApproval) {
          const renewed = await resumed.resume({ interruptId: second.interrupt.interruptId, approved: true });
          assert.equal(renewed.finishReason, 'completed');
          assert.equal(executionCount, expected.executionCount + 1);
          assert.equal(writeCount, 1);
          assert.equal(receivedVersion, current.revision);
          assert.deepEqual(receivedInput, approval.input);
        }
      });
    }
  });

for (const mode of ['stop', 'continue', 'implicit', 'cancel']) {
  test('preview review ' + mode + ' cannot grant human approval', async () => {
    const seen = [];
    const controller = new AbortController();
    let writes = 0;
    const agent = createAgent({
      model: aiSdk(actionSdk([], approval.input, approval.tool)),
      tools: {
        [approval.tool]: tool({
          enabled: true,
          kind: 'action',
          description: 'Update reservation',
          inputSchema: z.object({ reservationId: z.string(), guests: z.number() }),
          ...(mode !== 'implicit' && { approval: 'required' }),
          preview() {
            if (mode === 'cancel') controller.abort();
            return approval.initialPreview;
          },
          execute() {
            writes++;
            return 'Updated';
          },
        }),
      },
    }).threads(
      { conversations: lockedStore() },
      {
        version: '1',
        async reviewPreview(display) {
          seen.push(structuredClone(display));
          return mode === 'stop' ? 'stop' : 'continue';
        },
      },
    );
    const thread = agent.thread({ scope: ['restaurant', 'staff'] });
    const first = await thread.run('Update reservation', { signal: controller.signal });
    const { revision, ...display } = approval.initialPreview;
    assert.deepEqual(seen, mode === 'cancel' ? [] : [display]);
    assert.equal(writes, 0);
    if (mode === 'continue' || mode === 'implicit') {
      assert.equal(first.finishReason, 'interrupted');
      const result = await thread.resume({ interruptId: first.interrupt.interruptId, approved: true });
      assert.equal(result.finishReason, 'completed');
      assert.equal(writes, 1);
    } else assert.equal(first.interrupt, undefined);
  });
}

for (const mode of ['stop', 'conflict', 'failed_refresh']) {
  test('renewal after ' + mode + ' reviews the new target or retires the claim', async () => {
    let revision = '1';
    const seen = [],
      calls = [];
    const agent = createAgent({
      model: aiSdk(actionSdk([], approval.input, approval.tool)),
      tools: {
        [approval.tool]: tool({
          enabled: true,
          kind: 'action',
          description: 'Update reservation',
          inputSchema: z.object({ reservationId: z.string(), guests: z.number() }),
          approval: mode === 'conflict' ? 'not_required' : 'required',
          preview() {
            if (revision === '2' && mode === 'failed_refresh') throw new Error('offline');
            return { revision, summary: 'Update ' + revision, changes: {} };
          },
          execute(_, { expectedVersion }) {
            calls.push(expectedVersion);
            revision = '2';
            return { status: 'version_conflict' };
          },
        }),
      },
    }).threads(
      { conversations: lockedStore() },
      {
        version: '1',
        checkpoints: true,
        async reviewPreview({ summary }) {
          seen.push(summary);
          return mode === 'stop' && summary === 'Update 2' ? 'stop' : 'continue';
        },
      },
    );
    const thread = agent.thread({ scope: ['restaurant', 'staff'] });
    const first = await thread.run('Update reservation');
    assert.equal(first.finishReason, 'interrupted');
    if (mode === 'conflict') {
      assert.equal(first.interrupt.summary, 'Update 2');
    } else {
      if (mode === 'stop') revision = '2';
      const decision = { interruptId: first.interrupt.interruptId, approved: true };
      const second = await thread.resume(decision);
      assert.equal(second.finishReason, 'error');
      assert.equal((await thread.resume(decision)).errorCode, 'thread_conflict');
      if (mode === 'failed_refresh') {
        revision = '3';
        assert.notEqual((await thread.run('Update reservation')).errorCode, 'thread_conflict');
      }
    }
    assert.deepEqual(seen, mode === 'failed_refresh' ? ['Update 1'] : ['Update 1', 'Update 2']);
    assert.deepEqual(calls, mode === 'stop' ? [] : ['1']);
  });
}

test('the SDK keeps history only for an explicit conversation and isolates owner segments', async () => {
  const data = JSON.parse(readFileSync(new URL('fixtures/tool-contract/conversation.json', import.meta.url)));
  const prompts = [];
  const { offlineProvider } = await import('../examples/typescript/support/local-provider.mjs');
  const provider = offlineProvider('tables', prompt => {
    prompts.push(prompt);
    return { type: 'text', text: prompts.length < 3 ? data.reply : data.nextReply };
  });
  const agent = createAgent({ model: aiSdk(provider) });
  assert.equal((await agent.run(data.question)).threadId, null);
  const chat = agent.thread({ scope: data.owner });
  const first = await chat.run(data.question);
  assert.ok(!JSON.stringify(prompts[1]).includes(data.reply));
  assert.equal(first.threadId, chat.id);
  const wrong = agent.thread({ scope: data.other, id: chat.id });
  assert.equal((await wrong.run(data.followUp)).errorCode, data.missing);
  assert.equal(prompts.length, 2);
  const continued = agent.thread({ scope: data.owner, id: chat.id });
  const result = await continued.runStreamed(data.followUp).result;
  assert.equal(result.threadId, chat.id);
  assert.equal(result.text, data.nextReply);
  assert.ok(JSON.stringify(prompts[2]).includes(data.reply));
  assert.equal((await agent.run(data.followUp, { prior: [[data.question, data.reply]] })).threadId, null);
  assert.ok(JSON.stringify(prompts[3]).includes(data.reply));
});

test('chat and MCP share one paid quote per user, with idempotent retries', async t => {
  const cases = JSON.parse(readFileSync(new URL('fixtures/tool-contract/quotes.json', import.meta.url)));
  const receipts = new Map();
  let current = { user: 'alice', operation: 'first' };
  const tools = {
    quote: tool({
      kind: 'read',
      enabled: true,
      description: 'Quote the price for a party',
      outputSchema: z.string(),
      inputSchema: z.strictObject({ guests: z.int() }),
      execute({ guests }, { context: { user, operation } }) {
        if (!receipts.has(user)) receipts.set(user, { operation, guests, price: '¥' + guests * 4000 });
        const saved = receipts.get(user);
        return saved.operation === operation && saved.guests === guests ? saved.price : 'Limit reached';
      },
    }),
  };
  const server = createMcpServer({ name: 'shop', version: '1', tools });
  const client = new Client({ name: 'quotes', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL('https://shop.test/mcp'), {
      fetch: (url, init) => server.handle(new Request(url, init), { context: current, readOnly: true }),
    }),
  );
  const provider = offlineProvider('quote', prompt => {
    const last = prompt.at(-1);
    if (last.role === 'tool') return { type: 'text', text: last.content[0].output.value };
    const guests = Number(last.content[0].text.match(/\d+/)[0]);
    return { type: 'tool-call', toolCallId: crypto.randomUUID(), toolName: 'quote', input: JSON.stringify({ guests }) };
  });
  const agent = createAgent({ model: aiSdk(provider), tools });
  for (const { via, user, operation, guests, expected } of cases) {
    current = { user, operation };
    const actual =
      via === 'chat'
        ? (await agent.run('For ' + guests + '?', { context: current })).text
        : (await client.callTool({ name: 'quote', arguments: { guests } })).structuredContent;
    assert.equal(actual, expected, via + ' ' + user);
  }
  assert.deepEqual(
    [...receipts.values()],
    [
      { operation: 'first', guests: 2, price: '¥8000' },
      { operation: 'first', guests: 3, price: '¥12000' },
    ],
  );
});
