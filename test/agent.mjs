import { capture as diagnostics } from './turn.mjs';
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { AgentError, createAgent, memoryStorage, tool } from '@agent-inside/core';
import { tables, booking, calls } from './tools.ts';
import cases from './cases.json' with { type: 'json' };

// A shared schema must still fit in a single model request after closing its objects.
{
  let group = z.object({ guests: z.int() }).meta({ id: 'Guests' });
  for (let i = 0; i < 9; i++) group = z.object({ first: group, second: group }).meta({ id: 'Party' + i });
  const lookup = tool({
    description: 'Look up groups',
    inputSchema: group,
    outputSchema: z.int(),
    execute: assert.fail,
  });
  const text = z.string();
  const range = tool({
    description: 'Look up a date range',
    inputSchema: z.object({ from: text, to: text }),
    outputSchema: z.int(),
    execute: assert.fail,
  });
  const model = {
    async doGenerate({ tools }) {
      const { first, second } = tools[0].inputSchema.properties;
      assert.ok(first.$ref && first.$ref === second.$ref);
      assert.deepEqual(tools[1].inputSchema.properties, { from: { type: 'string' }, to: { type: 'string' } });
      return { content: [{ type: 'text', text: '{}' }] };
    },
  };
  const output = z.object({}).catchall(lookup.inputSchema);
  assert.deepEqual((await createAgent({ model, tools: { lookup, range } }).run('Hello', { output })).output, {});
}

// A deeply nested optional field must not prevent a format retry on a shallow field.
{
  let extra = z.int();
  for (let i = 0; i < 128; i++) extra = z.array(extra);
  const output = z.strictObject({ guests: z.int(), extra: extra.optional() });
  const answers = ['{"guests":"4"}', '{"guests":4}'];
  const model = {
    async doGenerate({ tools }) {
      assert.deepEqual(tools, []);
      return { content: [{ type: 'text', text: answers.shift() }] };
    },
  };
  assert.deepEqual((await createAgent({ model }).run('Four guests', { output })).output, { guests: 4 });
}

const seating = tool({
  description: 'Check seating for groups',
  inputSchema: z.object({
    groups: z.array(z.object({ area: z.enum(['window', 'bar']), size: z.int().max(8, 'privateNote') })),
  }),
  outputSchema: z.boolean(),
  execute: assert.fail,
});

const deposit = tool({
  description: 'Check a deposit',
  inputSchema: z.object({ amount: z.number() }),
  outputSchema: z.string(),
  execute({ amount }) {
    calls.push(String(amount));
    return String(amount);
  },
});

const party = tool({
  description: 'Read my party size',
  inputSchema: z.object({ booking: z.object({ guests: z.int() }).nullable().optional() }),
  outputSchema: z.array(z.object({ guests: z.int() })),
  execute() {
    calls.push('party');
    return [{ guests: 4 }];
  },
});
const cursorInput = z.object({ cursor: z.string() }).strict()['~standard'];
let cursorSchemas = 0;
const page = tool({
  description: 'List items starting at the supplied cursor',
  inputSchema: {
    '~standard': {
      ...cursorInput,
      jsonSchema: {
        input(options) {
          const schema = cursorInput.jsonSchema.input(options);
          schema.properties.cursor.description = 'Opaque page token ' + ++cursorSchemas;
          return schema;
        },
      },
    },
  },
  outputSchema: z.object({ items: z.array(z.number()), nextCursor: z.string().nullable() }),
  execute({ cursor }) {
    calls.push(cursor);
    const n = Number(cursor.slice(1));
    return { items: [n], nextCursor: n < 6 ? 'p' + (n + 1) : null };
  },
});

function toolCall([toolName, input], i) {
  return {
    type: 'tool-call',
    toolCallId: 't' + i,
    toolName,
    input: typeof input === 'string' ? input : JSON.stringify(input),
  };
}

for (const scenario of cases) {
  const clock = scenario.instant && mock.method(Date, 'now', () => Date.parse(scenario.instant));
  const { question, steps, text, stop, allowed = true, calls: expected, events: expectedEvents } = scenario;
  const requestText = scenario.localTime ? `Turn start: ${scenario.localTime}\nUser request: ${question}` : question;
  calls.length = 0;
  let generates = 0;
  const context = { allowed };
  const model = {
    async doGenerate({ prompt, tools }) {
      let step = steps.shift();
      assert.ok(step);
      if (scenario.excluded) assert.ok(!prompt[0].content.includes(scenario.excluded));
      if (scenario.feedback) assert.equal(prompt[0].content.includes(scenario.feedback), generates === 1);
      assert.equal(prompt[1].content[0].text, requestText);
      if (clock) {
        clock.mock.mockImplementation(() => Date.parse(scenario.instant) + 86400000);
        assert.doesNotMatch(prompt[0].content, /Use screen data/);
      }
      assert.ok(!JSON.stringify(prompt).includes('privateNote'));
      if (step.tier) {
        assert.equal(prompt.length, 2);
        assert.deepEqual(tools, []);
        step = JSON.stringify(step);
      } else if (step === '$answerOnly') {
        assert.equal(tools.length, 0);
        if (scenario.answerHint) {
          assert.ok(prompt[0].content.includes(scenario.answerHint));
          assert.match(prompt[0].content, /Wrong type: guests/);
          assert.equal(prompt.at(-1).content[0].output.value.totalJPY, 20000);
        }
        step = scenario.modelAnswer ?? text;
      } else if (++generates === (scenario.maxSteps ?? 5) + 1) {
        assert.deepEqual(tools, []);
      } else {
        assert.equal(
          tools.some(t => t.name === 'booking'),
          context.allowed,
        );
        if (scenario.hideFirst)
          assert.equal(
            tools.some(t => t.name === scenario.hideFirst),
            generates > 1,
          );
        const def = tools.find(t => t.name === 'tables');
        assert.ok(def.description.includes('totalJPY'));
        assert.ok(def.inputSchema.properties.guests);
        const cursor = tools.find(t => t.name === 'page').inputSchema.properties.cursor;
        assert.equal(cursor.description, 'Opaque page token ' + cursorSchemas);
      }
      if (step === '$revokeBooking') {
        context.allowed = false;
        step = ['booking', {}];
      }
      if (step === '$results' || step === '$next' || step === '$items') {
        const results = prompt.filter(m => m.role === 'tool').map(m => m.content[0].output.value);
        if (step === '$next') step = ['page', { cursor: results.at(-1).nextCursor }];
        else step = results.flatMap(r => (step === '$items' ? r.items : r.totalJPY)).join(',');
      }
      if (step === '$party') step = ['tables', { guests: prompt.at(-1).content[0].output.value[0].guests }];
      if (step === '$result') {
        const result = prompt.at(-1).content[0].output.value;
        step = String(result.totalJPY ?? result[0]);
      }
      const content = Array.isArray(step)
        ? (Array.isArray(step[0]) ? step : [step]).map(toolCall)
        : [{ type: 'text', text: step }];
      return {
        content,
        finishReason: { unified: Array.isArray(step) ? 'tool-calls' : 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  };
  const events = [];
  const logs = [];
  function capture(entry) {
    logs.push({ ...entry });
    entry.message = 'mutated';
    throw new Error('logger unavailable');
  }
  const logger = { debug: capture, log: capture, warn: capture, error: capture };
  function provider(tier) {
    return {
      doGenerate(request) {
        assert.equal(scenario.tiers.shift(), tier);
        return model.doGenerate(request);
      },
    };
  }
  const selected = scenario.tiers
    ? { routine: provider('routine'), reasoning: provider('reasoning'), advanced: provider('advanced') }
    : model;
  const hooks = [];
  function beforeGenerate({ step, tools }) {
    hooks.push(step);
    if (!step) return { activeTools: tools.map(t => t.name).filter(name => name !== scenario.hideFirst) };
  }
  const plugins = scenario.hideFirst ? [{ id: 'limit-tools', hooks: { beforeGenerate } }] : [];
  const reviewed = [];
  if (scenario.direct) {
    plugins.push(
      {
        id: 'price',
        hooks: { beforeGenerate: ({ getReads }) => (getReads().length ? { answer: scenario.direct } : undefined) },
      },
      {
        id: 'review',
        ...(scenario.reviewFailure === 'timeout' && { timeoutMs: 10 }),
        hooks: {
          afterGenerate({ text, getReads }) {
            if (!text) return;
            reviewed.push(text);
            if (scenario.reviewFailure === 'throw') throw new Error('privateNote');
            if (scenario.reviewFailure === 'timeout') return new Promise(() => {});
            if (text !== String(getReads()[0].result.totalJPY)) return { retry: { feedback: 'privateNote' } };
          },
        },
      },
    );
  }
  const agent = createAgent({
    model: selected,
    plugins,
    router: scenario.tiers?.[0] === 'router' ? provider('router') : undefined,
    limits: scenario.maxSteps === undefined ? undefined : { maxSteps: scenario.maxSteps },
    timeZone: scenario.timeZone,
    logger,
    tools: { tables, booking, page, party, deposit, seating },
  });
  const run = (async () => {
    const guests = scenario.structured === 'guestText' ? z.string().transform(Number).pipe(z.int()) : z.int();
    const reply = agent.stream(question, {
      context,
      output: scenario.structured ? z.strictObject({ guests, date: z.iso.date() }) : undefined,
      tokenBudget: scenario.tokenBudget,
      timeZone: scenario.overrideZone,
      instructions: scenario.instructionBytes && 'a'.repeat(scenario.instructionBytes),
    });
    for await (const event of reply.stream) {
      if (event.type === 'progress') events.push(event.stage);
    }
    return reply.result;
  })();
  if (stop === 'denied') await assert.rejects(run, /Access denied/);
  else {
    if (stop)
      await assert.rejects(
        run,
        error =>
          error instanceof AgentError &&
          error.reason === stop &&
          error.limitReason === scenario.limitReason &&
          error.message.includes(scenario.limitReason ?? stop),
      );
    else {
      const result = await run;
      assert.equal(result.status, 'completed');
      assert.deepEqual(result.output, scenario.structured ? JSON.parse(text) : text);
    }
    const turn = logs.at(-1);
    assert.equal(turn.finishReason, stop ?? 'completed');
    assert.equal(turn.limitReason, scenario.limitReason);
    if (scenario.limitReason) assert.equal(turn.totalTokens, scenario.totalTokens ?? 0);
    else assert.ok(turn.totalTokens > 0);
  }
  if (scenario.logs) {
    assert.deepEqual(
      logs.map(e => e.event),
      scenario.logs,
    );
    assert.equal(logs.at(-1).totalTokens, 6);
    assert.equal(logs[2].tool, 'tables');
    assert.ok(logs.every(e => e.durationMs >= 0));
    assert.doesNotMatch(JSON.stringify(logs), /guests|20000|private|four|mutated/);
  }
  if (expectedEvents) assert.deepEqual(events, expectedEvents);
  if (scenario.hideFirst) assert.deepEqual(hooks, [0, 1, 2]);
  if (scenario.direct) {
    assert.deepEqual(reviewed, scenario.reviewed);
    const warnings = logs.filter(e => e.event === 'review');
    assert.deepEqual(
      warnings.map(e => e.failed),
      scenario.reviewFailure ? [true] : [],
    );
    assert.ok(!JSON.stringify(warnings).includes('privateNote'));
    assert.ok(!JSON.stringify(warnings).includes(scenario.direct));
  }
  assert.deepEqual(calls, expected);
  assert.equal(steps.length, 0);
  if (clock) clock.mock.restore();
  if (scenario.tiers) assert.deepEqual(scenario.tiers, []);
}
console.log('TypeScript', cases.length, 'shared cases passed');

// Routing and a failed streaming attempt can both change access before generation.
{
  const context = { allowed: true };
  const storage = memoryStorage();
  const requests = [];
  const router = {
    doGenerate: () => ({ content: [{ type: 'text', text: '{"tier":"routine","confidence":1}' }] }),
  };
  const model = {
    doGenerate({ prompt }) {
      requests.push(prompt);
      if (requests.length === 1) return { content: [{ type: 'tool-call', toolName: 'booking', input: '{}' }] };
      return { content: [{ type: 'text', text: 'Found it.' }] };
    },
  };
  const { logger } = diagnostics();
  const agent = createAgent({
    model: { routine: model, reasoning: model, advanced: model },
    tools: { booking },
    router,
    logger,
  });
  const { threadId } = await agent.run('Find my booking', { context, storage });
  const saved = await storage.load(threadId);
  assert.deepEqual(saved.messages[1].tools[0].output, ['19:00']);
  const options = { context, storage, threadId };
  logger.debug = entry => {
    if (entry.event === 'routing') context.allowed = false;
  };
  await assert.rejects(agent.run('What time?', options), /Access denied/);
  assert.equal(requests.length, 2);
  logger.debug = () => {};
  for (const cancel of [false, true]) {
    context.allowed = true;
    const controller = new AbortController();
    let streams = 0;
    model.doStream = async ({ prompt }) => {
      streams++;
      assert.ok(JSON.stringify(prompt).includes('19:00'));
      await Promise.resolve();
      if (cancel) controller.abort();
      else context.allowed = false;
      throw new Error('Not implemented');
    };
    const reply = agent.stream('What time?', { ...options, signal: controller.signal });
    await assert.rejects(reply.result, cancel ? { name: 'AbortError' } : /Access denied/);
    assert.equal(streams, 1);
    assert.equal(requests.length, 2);
  }
  assert.deepEqual(await storage.load(threadId), saved);
}

// Each question has its own counter, even when the same agent is busy or the thread is reused.
{
  const model = {
    async doGenerate({ tools, prompt }) {
      const usage = { inputTokens: { total: 1 }, outputTokens: { total: 0 } };
      if (!tools.length) return { usage, content: [{ type: 'text', text: '19:00 is open' }] };
      const input = JSON.stringify({ guests: prompt.at(-1).content[0].text === 'Parallel' ? 3 : 4 });
      return { usage, content: [{ type: 'tool-call', toolName: 'tables', input }] };
    },
  };
  for (const maxSteps of [0, -1, 256, 1.5, NaN, Infinity, true, false, '2', null])
    assert.throws(() => createAgent({ model, limits: { maxSteps } }), /maxSteps/);
  for (const limits of [1, [], null, { max_steps: 1 }]) assert.throws(() => createAgent({ model, limits }), TypeError);
  assert.throws(() => createAgent({ model, maxSteps: 1 }), /maxSteps/);
  createAgent({ model, limits: { maxSteps: 255 } });

  const limits = { maxSteps: 1 };
  const seen = {};
  function beforeGenerate({ question, step, getReads }) {
    (seen[question] ??= []).push([step, getReads().map(r => r.result.totalJPY)]);
  }
  const plugins = [{ id: 'inspect', hooks: { beforeGenerate } }];
  const agent = createAgent({ model, tools: { tables }, limits, plugins });
  limits.maxSteps = 2;
  const storage = memoryStorage();
  const [first, parallel] = await Promise.all([agent.run('First', { storage }), agent.stream('Parallel').result]);
  const next = await agent.run('Next', { storage, threadId: first.threadId });
  for (const reply of [first, parallel, next]) assert.equal(reply.usage.requests, 2);
  for (const [question, total] of Object.entries({ First: 20000, Parallel: 15000, Next: 20000 }))
    assert.deepEqual(seen[question], [
      [0, []],
      [1, [total]],
    ]);
  calls.length = 0;
  await assert.rejects(agent.run('Budget', { tokenBudget: 1 }), { reason: 'limit', limitReason: 'token_budget' });
  assert.deepEqual(calls, [4]);
}

// The schema fits before the read. Its optional copy must yield to the actual result.
{
  const lookup = tool({
    description: 'Look up a record',
    inputSchema: z.object({}),
    outputSchema: z.string().describe('unitLabel'.repeat(6500)),
    execute: () => 'a'.repeat(10000),
  });
  const model = {
    async doGenerate({ tools, prompt }) {
      if (tools.length) {
        assert.ok(tools[0].description.includes('unitLabel'));
        return { content: [toolCall(['lookup', {}], 0)] };
      }
      assert.ok(!prompt[0].content.includes('unitLabel'));
      assert.equal(prompt.at(-1).content[0].output.value, "'" + 'a'.repeat(10000) + "'");
      return { content: [{ type: 'text', text: 'Found' }] };
    },
  };
  const attempts = [];
  function beforeGenerate({ step, answerOnly }) {
    attempts.push([step, answerOnly]);
  }
  const plugins = [{ id: 'inspect', hooks: { beforeGenerate } }];
  const agent = createAgent({ model, tools: { lookup }, limits: { maxSteps: 1 }, plugins });
  assert.equal((await agent.run('Find it')).output, 'Found');
  // Rebuilding without optional schemas does not count as another generation.
  assert.deepEqual(attempts, [
    [0, false],
    [1, true],
  ]);
}

// Dropping output hints cannot bring an oversized question under its own limit.
{
  const agent = createAgent({ model: { doGenerate: assert.fail }, tools: { page } });
  const before = cursorSchemas;
  await assert.rejects(agent.run('q'.repeat(16385)), { limitReason: 'request_size' });
  assert.ok(cursorSchemas - before <= 1);
}

// Oversized calls stop before dispatch. A valid read can exceed the evidence
// budget or leave too little room for a second model request.
for (const [query, size, expected, reason] of [
  ['q'.repeat(20000), 0, ['generate'], undefined],
  ['q'.repeat(13200), 0, ['generate', 'read'], 'request_size'],
  ['q', 13200, ['generate', 'read'], 'request_size'],
  ['q', 20000, ['generate', 'read'], undefined],
]) {
  const events = [];
  const { turn: result, logger } = diagnostics();
  const agent = createAgent({
    logger,
    model: {
      async doGenerate() {
        events.push('generate');
        const part = { type: 'tool-call', toolName: 'lookup', input: JSON.stringify({ query }) };
        return { content: [part] };
      },
    },
    tools: {
      lookup: tool({
        description: 'a'.repeat(53000),
        inputSchema: z.object({ query: z.string() }),
        outputSchema: z.string(),
        execute() {
          events.push('read');
          return 'x'.repeat(size);
        },
      }),
    },
  });
  await assert.rejects(agent.run('find'), Error);
  assert.equal(result.finishReason, 'limit');
  assert.equal(result.limitReason, reason);
  assert.deepEqual(events, expected);
}

// A malformed usage report must not buy another model request.
{
  let requests = 0;
  const { turn: result, logger } = diagnostics();
  const agent = createAgent({
    logger,
    tools: { tables },
    model: {
      async doGenerate() {
        requests++;
        return {
          content:
            requests === 1
              ? [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }]
              : [{ type: 'tool-call', toolName: 'tables', input: '{}' }],
          usage: { inputTokens: { total: requests === 1 ? 5 : -4 }, outputTokens: { total: 0 } },
        };
      },
    },
  });
  await assert.rejects(agent.run('Table for four?', { tokenBudget: 6 }), Error);
  assert.equal(requests, 2);
  assert.equal(result.finishReason, 'limit');
  assert.equal(result.limitReason, 'token_budget');
  assert.equal(result.totalTokens, undefined);
}

// Wrap only the telemetry sink. The SDK still propagates application failures.
// Stream progress reports generate and still surfaces model failures.
{
  const events = [];
  const model = {
    async doGenerate() {
      return { content: [{ type: 'text', text: 'ok' }] };
    },
  };
  const agent = createAgent({ model });
  const reply = agent.stream('Hello');
  for await (const event of reply.stream) {
    if (event.type === 'progress') events.push(event.stage);
  }
  assert.equal((await reply.result).output, 'ok');
  assert.deepEqual(events, ['generate']);
  model.doGenerate = async () => {
    throw new Error('model failed');
  };
  const failed = agent.stream('Hello');
  for await (const event of failed.stream) void event;
  await assert.rejects(failed.result, /model failed/);
}

// Validation can clone one array and change the meaning of another.
{
  const lookup = tool({
    description: 'Read',
    inputSchema: z.object({
      ids: z.array(z.int()).describe('Chosen IDs'),
      amounts: z
        .array(z.int())
        .transform(values => values.map(n => n * 100))
        .describe('Original units'),
      count: z.int().default(2).describe('Default count'),
    }),
    outputSchema: z.int(),
    execute(args) {
      assert.deepEqual(args, { ids: [1], amounts: [200], count: 2 });
      return 1;
    },
  });
  const model = {
    async doGenerate({ prompt }) {
      if (prompt.at(-1).role !== 'tool')
        return { content: [{ type: 'tool-call', toolName: 'lookup', input: '{"ids":[1],"amounts":[2]}' }] };
      assert.equal(prompt.at(-1).content[0].output.value, 1);
      return { content: [{ type: 'text', text: 'done' }] };
    },
  };
  assert.equal((await createAgent({ model, tools: { lookup } }).run('Read')).output, 'done');
}

// A change batched with a lookup waits for the evidence, then still asks for approval.
for (const preview of [true, false]) {
  const made = [];
  const reserve = tool({
    id: 'booking.create',
    description: 'Reserve a table',
    inputSchema: z.object({ guests: z.int() }),
    outputSchema: z.string(),
    preview: ({ guests }) => ({ revision: '1', summary: 'Table for ' + guests, changes: { guests } }),
    execute({ guests }) {
      made.push(guests);
      return 'Reserved';
    },
  });
  const replies = [
    [
      ['reserve', { guests: 9 }],
      ['tables', { guests: 4 }],
    ],
    [['reserve', { guests: 4 }]],
  ];
  const model = { doGenerate: () => ({ content: replies.shift().map(toolCall) }) };
  calls.length = 0;
  const agent = createAgent({ model, tools: { tables, reserve }, version: '1' });
  const result = await agent.run('Reserve for four if possible', {
    storage: memoryStorage(),
    newThreadId: crypto.randomUUID(),
    preview,
  });
  assert.equal(result.status, preview ? 'pending' : 'executed');
  assert.deepEqual(calls, [4]);
  assert.deepEqual(made, preview ? [] : [4]);
  assert.equal(replies.length, 0);
}

// Access revoked by one lookup stops the rest of its batch.
{
  const context = { allowed: true };
  const revoke = tool({
    description: 'End access',
    inputSchema: z.object({}),
    outputSchema: z.string(),
    execute() {
      context.allowed = false;
      return 'Ended';
    },
  });
  const secret = tool({
    description: 'Read private data',
    inputSchema: z.object({}),
    outputSchema: z.string(),
    enabled: context => context.allowed,
    execute: assert.fail,
  });
  const model = {
    doGenerate: () => ({
      content: [
        ['revoke', {}],
        ['secret', {}],
      ].map(toolCall),
    }),
  };
  await assert.rejects(createAgent({ model, tools: { revoke, secret } }).run('Go', { context }), /Access denied/);
}
