import { Observation } from '../dist/conversation/observation.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent, tool } from '@agent-inside/core';
import { fixtureAgent as createAiSdkAgent } from './runtime-fixture.mjs';
import { defineProvider } from '@agent-inside/core/provider';
import { createAgentClient } from '@agent-inside/core/client';
import { lookupQuestion } from '../dist/routing/questions.js';
import { decisions } from '../dist/loop/decisions.js';
import { lockedStore } from './action-fixture.mjs';

function pickChoice(question, prefer) {
  const choices = Object.keys(question.criteria ?? {});
  if (prefer && choices.includes(prefer)) return prefer;
  return choices.includes('accept')
    ? 'accept'
    : choices.includes('routine')
      ? 'routine'
      : choices.includes('other')
        ? 'other'
        : choices[0];
}

function makeDirectProvider({ onDecide, onGenerate, prefer }) {
  return defineProvider({
    models: 'test-model',
    capabilities: { 'test-model': { tools: true, maxOutputTokens: true } },
    async decide(input) {
      onDecide?.(input);
      const answers = {};
      for (const [key, q] of Object.entries(input.questions)) {
        answers[key] = { type: 'choice', choice: pickChoice(q, prefer), confidence: 1 };
      }
      return { answers, tokens: 1, inputTokens: 1, outputTokens: 0 };
    },
    generate: onGenerate,
  });
}

test('agent registration rejects attempts to change the review policy', () => {
  const model = makeDirectProvider({
    onGenerate: async () => ({ status: 'calls', calls: [], tokens: 1 }),
  });
  const sdk = new MockLanguageModelV4();
  assert.throws(() => createAgent({ model, review: 'off' }), /review/);
  assert.throws(
    () =>
      createAiSdkAgent({
        provider: { models: { routine: sdk, reasoning: sdk, advanced: sdk }, decide: async () => undefined },
        review: null,
      }),
    /review/,
  );
  const options = Object.create({
    get review() {
      return false;
    },
  });
  assert.throws(() => createAgent(Object.assign(options, { model })), /review/);
});

test('reviews reads and writes and returns replies locally', async () => {
  const readStock = tool({
    kind: 'read',
    description: 'Read stock price',
    inputSchema: z.strictObject({ sku: z.string() }),
    execute: async ({ sku }) => ({ sku, price: 1500 }),
  });
  let writes = 0;
  const book = tool({
    kind: 'action',
    description: 'Confirm booking',
    inputSchema: z.strictObject({ sku: z.string() }),
    approval: 'not_required',
    async execute({ sku }) {
      writes++;
      return { booked: sku };
    },
  });

  async function runDirect(callTool, reject = false) {
    const decisionStages = [];
    let called = false;
    const model = makeDirectProvider({
      prefer: reject ? 'retry' : callTool,
      onDecide(input) {
        if ('review' in input.questions) decisionStages.push('review');
        else decisionStages.push('classify');
      },
      async onGenerate() {
        if (!called) {
          called = true;
          return {
            status: 'calls',
            calls: [{ name: callTool, args: { sku: 'red' }, id: 'c1' }],
            tokens: 2,
          };
        }
        return {
          status: 'calls',
          calls: [{ name: 'answer_question', args: { message: 'Done.' }, id: 'c2' }],
          tokens: 2,
        };
      },
    });
    const agent = createAgent({ model, tools: { readStock, book } });
    const result = await agent.run('Check or book red');
    if (!reject) assert.equal(result.finishReason, 'completed');
    return decisionStages;
  }

  const read = await runDirect('readStock');
  assert.ok(read.filter(s => s === 'review').length === 1);
  const approved = await runDirect('book');
  assert.ok(approved.includes('review'));
  assert.equal(writes, 1);
  const rejected = await runDirect('book', true);
  assert.ok(rejected.includes('review'));
  assert.equal(writes, 1);
});

test('a single model skips automatic read classification when the initial read cannot be forced', async () => {
  const read = lookupQuestion([{ name: 'stock', description: 'Stock', parameters: {} }], true);
  const single = { routine: 'one', reasoning: 'one', advanced: 'one' };
  let calls = 0;
  const observation = new Observation();
  const driver = decisions(
    'Check stock',
    {
      async decide() {
        calls++;
        return { tokens: 1, answers: { difficulty: { type: 'choice', choice: 'routine', confidence: 1 } } };
      },
    },
    observation,
  );
  const input = { options: { read }, hasPriorContext: false };
  const tiers = Object.keys(single);
  await driver.route(single, true, input, tiers);
  assert.equal(calls, 0);
  observation.control = { instructions: [{ role: 'user', content: 'Ask for a store first' }] };
  await driver.route(single, true, input);
  assert.equal(calls, 0);
  await driver.route(single, false, input);
  assert.equal(calls, 1);
  await driver.route({ ...single, advanced: 'two' }, true, input, tiers);
  assert.equal(calls, 2);
});

for (const choice of ['accept', 'retry']) {
  test('history compaction requires an accepted summary: ' + choice, async () => {
    const trace = new Observation();
    let reviews = 0;
    const driver = decisions(
      'next',
      {
        async decide({ state, questions }) {
          assert.ok(questions.review);
          reviews++;
          assert.equal(state.summary, 'Stock was 12 bottles.');
          return { tokens: 1, answers: { review: { type: 'choice', choice, confidence: 1 } } };
        },
      },
      trace,
    );
    const previous = { through: 't0', summary: 'Stock pending.' };
    const memory = {
      checkpoint: previous,
      batch: { through: 't1', ids: ['t1'], turns: ['User asked about stock and got 12 bottles.'.repeat(5)] },
    };
    const oversized = await driver.checkpoint(memory, undefined, async () => '🍷'.repeat(200));
    assert.equal(oversized, previous);
    assert.equal(reviews, 0);
    const size = trace.entries.find(e => e.stage === 'compact').compaction;
    assert.equal(size.accepted, false);
    assert.ok(size.afterBytes >= size.beforeBytes);
    const checkpoint = await driver.checkpoint(memory, undefined, async () => 'Stock was 12 bottles.');
    assert.equal(reviews, 1);
    const reviewed = trace.entries.findLast(e => e.stage === 'compact').compaction;
    assert.equal(reviewed.accepted, choice === 'accept');
    assert.ok(reviewed.afterBytes < reviewed.beforeBytes);
    assert.deepEqual(checkpoint, choice === 'accept' ? { through: 't1', summary: 'Stock was 12 bottles.' } : previous);
  });
}

test('AI SDK reviews the write proposal before dispatch', async () => {
  let reviewCalls = 0;
  let step = 0;
  const model = new MockLanguageModelV4({
    async doGenerate() {
      step++;
      return {
        content:
          step === 1
            ? [{ type: 'tool-call', toolCallId: 'c1', toolName: 'book', input: '{"sku":"red"}' }]
            : [{ type: 'text', text: 'Booked red.' }],
        finishReason: { unified: step === 1 ? 'tool-calls' : 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 3, text: 3, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
  const book = tool({
    kind: 'action',
    description: 'Book item',
    inputSchema: z.strictObject({ sku: z.string() }),
    approval: 'not_required',
    execute: async ({ sku }) => ({ booked: sku }),
  });
  const agent = createAiSdkAgent({
    provider: {
      models: { routine: model, reasoning: model, advanced: model },
      async decide({ questions }) {
        if ('review' in questions) reviewCalls++;
        const answers = {};
        for (const [key, q] of Object.entries(questions)) {
          answers[key] = { type: 'choice', choice: pickChoice(q), confidence: 1 };
        }
        return { answers, tokens: 1, inputTokens: 1, outputTokens: 0 };
      },
    },
    tools: { book },
  });
  const result = await agent.run('Book red');
  assert.equal(result.finishReason, 'completed', JSON.stringify(result));
  assert.ok(reviewCalls >= 1);
});

test('streaming publishes one reply after success and no draft on generation failure', async () => {
  for (const success of [true, false]) {
    const model = makeDirectProvider({
      onGenerate: async () =>
        success
          ? {
              status: 'calls',
              calls: [{ name: 'answer_question', args: { message: 'Stock is 12.' }, id: 'c1' }],
              tokens: 2,
            }
          : { status: 'unavailable', tokens: 1 },
    });
    const response = await createAgent({ model }).runStreamed('How many?').toResponse();
    const body = await response.text();
    assert.equal(body.includes('event: delta'), false);
    assert.equal(body.split('Stock is 12.').length - 1, success ? 1 : 0);
    assert.ok(body.includes(success ? 'event: reply' : 'event: error'));
  }
});

test('review does not replace human approval', async () => {
  let writes = 0;
  const book = tool({
    kind: 'action',
    description: 'Book table',
    inputSchema: z.strictObject({ guests: z.number().int() }),
    preview: ({ guests }) => ({
      revision: 'v1',
      summary: `Book for ${guests}`,
      changes: { guests: { after: guests } },
    }),
    async execute() {
      writes++;
      return { ok: true };
    },
  });
  const pendingModel = makeDirectProvider({
    onGenerate: async () => ({
      status: 'calls',
      calls: [{ name: 'book', args: { guests: 4 }, id: 'c1' }],
      tokens: 2,
    }),
  });
  const pendingAgent = createAgent({
    model: pendingModel,
    tools: { book },
    storage: lockedStore(),
    version: '1',
    ttlMs: 60_000,
  });
  const pendingClient = createAgentClient({
    endpoint: 'https://example.test/chat',
    fetch: async () => pendingAgent.thread().runStreamed('Book for 4').toResponse(),
  });
  const pendingReply = await pendingClient.send('Book for 4');
  assert.equal(writes, 0);
  assert.equal(pendingReply.finishReason, 'interrupted');
  assert.ok(pendingReply.interrupt);
});
