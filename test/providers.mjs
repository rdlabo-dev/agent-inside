import { capture } from './turn.mjs';
// Check real provider serialization with a local HTTP substitute, never credentials.
import { registerHooks } from 'node:module';
import decisions from './decisions.json' with { type: 'json' };
import { createGateway } from 'ai';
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
const files = [{ data: Buffer.from(image, 'base64'), mediaType: 'image/png' }];
const output = z.strictObject({ count: z.int() });
const responses = [
  [
    opts => createOpenAI(opts)('gpt-4.1'),
    {
      output: [
        { type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] },
      ],
      usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 },
    },
  ],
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
    async fetch(url, init) {
      calls++;
      const body = JSON.parse(String(init.body));
      const path = new URL(url).pathname;
      let schema;
      if (path.endsWith('/responses')) {
        assert.equal(body.input.at(-1).content.at(-1).type, 'input_image');
        assert.equal(body.text.format.type, 'json_schema');
        schema = body.text.format.schema;
      } else if (path.endsWith('/chat/completions')) {
        assert.equal(body.messages.at(-1).content.at(-1).type, 'image_url');
        assert.equal(body.response_format.type, 'json_schema');
        schema = body.response_format.json_schema.schema;
      } else if (path.endsWith('/messages')) {
        assert.equal(body.messages.at(-1).content.at(-1).type, 'image');
        assert.equal(body.output_config.format.type, 'json_schema');
        schema = body.output_config.format.schema;
      } else {
        assert.match(path, /:generateContent$/);
        assert.equal(body.contents.at(-1).parts.at(-1).inlineData.mimeType, 'image/png');
        assert.equal(body.generationConfig.responseMimeType, 'application/json');
        schema = body.generationConfig.responseJsonSchema;
      }
      assert.ok(String(init.body).includes(image));
      assert.equal(schema.properties.count.type, 'integer');
      return Response.json(response);
    },
  });
  const { turn, logger } = capture();
  const result = await createAgent({ model, logger }).run('Number of seats?', { files, output });
  assert.deepEqual(result.output, { count: 4 }, model.provider);
  assert.equal(calls, 1);
  assert.equal(turn.totalTokens, 7);
}

// Exercise the provider serializer, including distinct files of the same type.
{
  const model = createGoogleGenerativeAI({
    apiKey: 'local',
    async fetch(_, init) {
      const parts = JSON.parse(String(init.body)).contents[0].parts;
      assert.deepEqual(
        parts.slice(1).map(p => p.inlineData),
        [
          { mimeType: 'audio/wav', data: 'YQ==' },
          { mimeType: 'audio/wav', data: 'Yg==' },
          { mimeType: 'application/pdf', data: 'Yw==' },
        ],
      );
      return Response.json(responses.at(-1)[1]);
    },
  })('gemini-2.5-flash');
  const result = await createAgent({ model }).run('Compare', {
    files: [
      new File(['a'], 'a.wav', { type: 'audio/wav' }),
      new Blob(['b'], { type: 'audio/wav' }),
      new File(['c'], 'c.pdf', { type: 'application/pdf' }),
    ],
    output,
  });
  assert.deepEqual(result.output, { count: 4 });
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
  assert.equal(body.parallel_tool_calls, false);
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
  const { turn, logger } = capture();
  const run = createAgent({ ...options, logger, tools: { tables } }).run('A table for four?');
  if (finish === 'completed') {
    const result = await run;
    assert.equal(result.status, 'completed');
    assert.deepEqual(calls, [4]);
    assert.equal(result.output, '20000');
    assert.equal(turn.totalTokens, 9);
    assert.equal(result.usage.totalTokens, 9);
    assert.equal(result.usage.requests, 3);
  } else {
    await assert.rejects(run, Error);
    assert.deepEqual(calls, []);
  }
  assert.equal(turn.finishReason, finish);
}
const model = createOpenAI({
  apiKey: 'local',
  async fetch(url, init) {
    assert.ok(url.endsWith('/v1/responses'));
    const body = JSON.parse(init.body);
    if (!body.tools?.length) {
      assert.equal(body.parallel_tool_calls, undefined);
      assert.match(JSON.stringify(body.input), /tables/);
      return Response.json({ output: [{ ...answer, content: [{ ...answer.content[0], text: 'accept' }] }], usage });
    }
    return Response.json(generate(body));
  },
})('gpt-4.1');
await lookup({ model });

// OpenAI Responses can put a draft before the actual verdict. Only the final message may decide.
function reviewMessage(phase, text) {
  return { ...answer, id: phase, phase, status: 'completed', content: [{ ...answer.content[0], text }] };
}

const draft = reviewMessage('commentary', '{"guests":4}');
const final = reviewMessage('final_answer', 'accept');
const phased = createOpenAI({
  apiKey: 'local',
  async fetch() {
    return Response.json({ status: 'completed', output: [draft, reviewMessage('final_answer', 'How many?')], usage });
  },
}).responses('gpt-4.1');
assert.equal((await createAgent({ model: phased }).run('Find a table.')).output, 'How many?');

for (const [output, finish, status = 'completed'] of [
  [[draft, final], 'completed'],
  [[reviewMessage('commentary', 'accept')], 'error'],
  [[reviewMessage('commentary', 'intent'), final], 'error'],
  [[draft, { ...final, phase: undefined }], 'error'],
  [[final, draft], 'error'],
  [[final, final], 'error'],
  [[draft, final], 'error', 'incomplete'],
  [[draft, { ...final, status: 'incomplete' }], 'error'],
  [[{ ...draft, content: [{ type: 'refusal', refusal: 'No' }] }, final], 'error'],
]) {
  const reviewer = createOpenAI({
    apiKey: 'local',
    async fetch() {
      return Response.json({ output, status, usage });
    },
  }).responses('gpt-4.1');
  await lookup({ model, reviewer }, finish);
}

let truncated;
let routerAnswer = review;
const reviewer = openRouterJev({
  async create({ decisionsV1Request: input }) {
    assert.equal(input.model, 'typesafe/jev-1.14');
    checkDecision(input);
    return { answers: { review: routerAnswer }, usage: { inputTokens: 2, outputTokens: 1 }, truncated };
  },
});
await lookup({ model, reviewer });
for (truncated of [true, null]) await lookup({ model, reviewer }, 'error');
truncated = false;
for (const confidence of [undefined, 1n, { toJSON: () => 1 }]) {
  routerAnswer = { ...review, confidence };
  await lookup({ model, reviewer }, 'error');
}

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
// A transient import failure must not poison this provider for later requests.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@ai-sdk/openai') throw new Error('Unavailable provider');
    return next(specifier, context);
  },
});
try {
  await assert.rejects(workers.doGenerate({ prompt: [] }), /Unavailable provider/);
} finally {
  hook.deregister();
}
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

for (const { choices, truncated, finish, confidence } of decisions) {
  const reviewer = createOpenAI({
    apiKey: 'local',
    async fetch(url, init) {
      assert.ok(url.endsWith('/v1/decisions'));
      const { input, questions } = JSON.parse(init.body);
      assert.match(JSON.stringify(input), /tables/);
      assert.deepEqual(questions[0].choices.map(c => c.value).sort(), ['accept', 'arguments', 'intent']);
      const answers = choices.map(choice =>
        choice === null
          ? { name: 'review', type: 'refusal' }
          : { name: 'review', type: 'choice', choice, confidence, probabilities: [{ value: choice, probability: 1 }] },
      );
      return Response.json({ answers, truncated, usage });
    },
  }).decisionModel('test');
  await lookup({ model, reviewer }, finish);
}

for (const [truncated, confidence] of [
  [true, 1],
  [false, 1],
  [false, 2],
]) {
  const google = createGoogleGenerativeAI({
    apiKey: 'local',
    async fetch(url, init) {
      assert.ok(url.includes('/v1beta/decisions'));
      const { input, questions } = JSON.parse(init.body);
      checkDecision({ state: input, questions });
      return Response.json({
        truncated,
        answers: { review: { ...review, probabilities: { accept: 1, arguments: 0, intent: 0 } } },
        usage: { total_input_tokens: 2, total_output_tokens: 1, total_tokens: 3 },
      });
    },
  });
  const gateway = createGateway({
    apiKey: 'local',
    async fetch(url, init) {
      assert.ok(url.endsWith('/decision-model'));
      const { stateParts, questions } = JSON.parse(init.body);
      checkDecision({ state: stateParts, questions });
      return Response.json({
        truncated,
        answers: { review: { ...review, confidence } },
        usage: { inputTokens: 2, outputTokens: 1 },
      });
    },
  });
  if (confidence === 1)
    await lookup({ model, reviewer: google.decisionModel('gemini-decision-2') }, truncated ? 'error' : 'completed');
  const reviewer = gateway.decisionModel('typesafe-ai/jev');
  await lookup({ model, reviewer }, truncated || confidence > 1 ? 'error' : 'completed');
}

// No fallback if the reviewer cannot verify the original decision or is cancelled.
{
  const reviewer = {
    supportedQuestionTypes: ['choice'],
    async doDecide() {
      return { answers: { review } };
    },
  };
  await lookup({ model, reviewer }, 'error');
  await lookup({ model, reviewer: { supportedQuestionTypes: [], doDecide: assert.fail } }, 'error');
  const controller = new AbortController();
  reviewer.doDecide = async ({ abortSignal }) => {
    assert.equal(abortSignal, controller.signal);
    controller.abort();
    return { answers: { review }, response: { body: { answers: { review } } } };
  };
  await assert.rejects(
    createAgent({ model, reviewer, tools: { tables } }).run('Four?', { signal: controller.signal }),
    { name: 'AbortError' },
  );
  assert.deepEqual(calls, []);
}
