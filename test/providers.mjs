// Check real provider serialization with a local HTTP substitute, never credentials.
import assert from 'node:assert/strict';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAgent } from '@agent-inside/core';
import { openRouterJev } from '@agent-inside/core/openrouter';
import { vercelDecisions } from '@agent-inside/core/vercel';
import { workersProvider } from '@agent-inside/core/cloudflare';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

const text = '{"count":4}';
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const images = [{ data: Buffer.from(image, 'base64'), mediaType: 'image/png' }];
const output = z.strictObject({ count: z.int() });
const responses = [
  [
    opts => createOpenAI(opts).chat('gpt-4.1'),
    {
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 2 },
    },
  ],
  [
    opts => createAnthropic(opts)('claude-sonnet-4-6'),
    {
      type: 'message',
      id: 'test',
      role: 'assistant',
      model: 'claude-sonnet-4-6',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 2 },
    },
  ],
  [
    opts => createGoogleGenerativeAI(opts)('gemini-2.5-flash'),
    {
      candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
    },
  ],
];
for (const [connect, response] of responses) {
  let calls = 0;
  const model = connect({
    apiKey: 'local',
    async fetch(_, init) {
      calls++;
      const body = String(init.body);
      assert.ok(body.includes(image));
      assert.ok(body.includes('"count"'));
      return Response.json(response);
    },
  });
  const result = await createAgent({ model }).run('Number of seats?', { images, output });
  assert.deepEqual(result.output, { count: 4 }, model.provider);
  assert.equal(calls, 1);
  assert.equal(result.totalTokens, 7);
}

// Every decision binding must pass through the same reviewed lookup.
const review = { type: 'choice', choice: 'accept' };
const usage = { input_tokens: 2, output_tokens: 1, total_tokens: 3 };
const request = { type: 'function_call', id: 'fc_test', call_id: 'c', name: 'tables', arguments: '{"guests":4}' };
const answer = {
  type: 'message',
  id: 'm',
  role: 'assistant',
  content: [{ type: 'output_text', text: '20000', annotations: [] }],
};
function generate(body) {
  assert.ok(body.tools.some(t => t.name === 'tables'));
  const complete = body.input.some(x => x.type === 'function_call_output');
  return { output: [complete ? answer : request], usage };
}
function checkDecision({ state, questions }) {
  assert.match(JSON.stringify(state), /tables/);
  assert.equal(questions.review.type, 'choice');
}
async function lookup(options, finish = 'completed') {
  calls.length = 0;
  const result = await createAgent({ ...options, tools: { tables } }).run('A table for four?');
  assert.equal(result.finishReason, finish);
  if (finish === 'completed') {
    assert.deepEqual(calls, [4]);
    assert.equal(result.text, '20000');
    assert.equal(result.totalTokens, 9);
  } else assert.deepEqual(calls, []);
}
const model = createOpenAI({
  apiKey: 'local',
  async fetch(_, init) {
    return Response.json(generate(JSON.parse(init.body)));
  },
}).responses('gpt-4.1');
let truncated = false;
const reviewer = openRouterJev({
  async create({ decisionsV1Request: input }) {
    assert.equal(input.model, 'typesafe/jev-1.14');
    checkDecision(input);
    return { answers: { review }, usage: { inputTokens: 2, outputTokens: 1 }, truncated };
  },
});
await lookup({ model, reviewer });
truncated = true;
await lookup({ model, reviewer }, 'error');

const originalFetch = globalThis.fetch;
try {
  const choice = { ...review, name: 'review' };
  const refusal = { type: 'refusal', name: 'review' };
  for (const [answers, finish] of [
    [[choice], 'completed'],
    [[choice, refusal], 'error'],
    [[refusal], 'error'],
  ]) {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://ai-gateway.vercel.sh/v1/decisions');
      const body = JSON.parse(init.body);
      assert.match(body.input, /tables/);
      assert.equal(body.questions[0].name, 'review');
      assert.ok(body.questions[0].choices.some(c => c.value === 'intent'));
      return Response.json({ answers, usage });
    };
    await lookup({ model, reviewer: vercelDecisions('local') }, finish);
  }
} finally {
  globalThis.fetch = originalFetch;
}

const workers = workersProvider(
  {
    async run(id, body, { gateway }) {
      assert.equal(gateway.id, 'demo');
      assert.ok(gateway.skipCache && !gateway.collectLog);
      if (id === 'typesafe/jev-1.14.0') {
        checkDecision(body);
        return { result: { answers: { review }, usage } };
      }
      assert.equal(id, 'openai/gpt-4.1');
      assert.equal(body.store, false);
      return Response.json(generate(body));
    },
  },
  'demo',
  'gpt-4.1',
);
await lookup({ model: workers });
let overrides = 0;
await lookup({
  model: workers,
  async reviewer() {
    overrides++;
    return { choice: 'accept', tokens: 3 };
  },
});
assert.ok(overrides);
