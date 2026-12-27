import { capture as diagnostics } from './turn.mjs';
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { AgentError, createAgent, memoryStorage, tool } from '@agent-inside/core';
import { tables, booking, calls } from './tools.ts';
import cases from './cases.json' with { type: 'json' };

const party = tool({
  description: 'Read my party size',
  inputSchema: z.object({}),
  outputSchema: z.array(z.object({ guests: z.int() })),
  execute() {
    calls.push('party');
    return [{ guests: 4 }];
  },
});
const warehouse = tool({
  description: 'Warehouse stock only',
  inputSchema: z.object({}),
  outputSchema: z.int(),
  execute() {
    throw Error('Wrong source');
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

function expense(name, description, field, label, amount) {
  return tool({
    description,
    inputSchema: z.object({ [field]: z.string().describe(label) }),
    outputSchema: z.object({ amount: z.int().describe('Expense amount') }),
    execute(args) {
      calls.push(name + ':' + args[field]);
      return { amount };
    },
  });
}

for (const scenario of cases) {
  const clock = scenario.instant && mock.method(Date, 'now', () => Date.parse(scenario.instant));
  const { question, steps, text, stop, allowed = true, calls: expected, events: expectedEvents } = scenario;
  const requestText = scenario.localTime ? `Turn start: ${scenario.localTime}\nUser request: ${question}` : question;
  calls.length = 0;
  let generates = 0;
  let priorSchemas = cursorSchemas;
  const context = { allowed };
  const model = new MockLanguageModelV4({
    modelId: 'offline',
    async doGenerate({ prompt, tools }) {
      const conversions = cursorSchemas - priorSchemas;
      priorSchemas = cursorSchemas;
      let step = steps.shift();
      assert.ok(step);
      if (tools) assert.equal(prompt[1].content[0].text, requestText);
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
        step = text;
      } else if (tools && ++generates === (scenario.maxSteps ?? 5) + 1) {
        assert.deepEqual(tools, []);
      } else if (tools && scenario.expenses) {
        assert.deepEqual(
          tools.map(t => t.name),
          Object.keys(scenario.expenses),
        );
      } else if (tools) {
        assert.equal(
          tools.some(t => t.name === 'booking'),
          context.allowed,
        );
        const def = tools.find(t => t.name === 'tables');
        assert.ok(def.description.includes('totalJPY'));
        assert.ok(def.inputSchema.properties.guests);
      } else {
        assert.deepEqual(
          prompt.map(m => m.role),
          ['system', 'user'],
        );
        const { proposal, description, question: request, history } = JSON.parse(prompt[1].content[0].text);
        assert.equal(request, requestText);
        assert.equal(history.length, calls.length);
        assert.ok(proposal.name);
        if (scenario.expenses) {
          const [source, field, label] = scenario.expenses[proposal.name];
          assert.doesNotMatch(description, /Expense amount/);
          const [base, reads] = description.split('\nReads [name,input,output]: ');
          assert.equal(base, source + '\nParameters: ' + JSON.stringify({ [field]: label }));
          assert.deepEqual(
            JSON.parse(reads),
            Object.keys(scenario.expenses).map(name => [name, [field], ['amount']]),
          );
        }
        if (proposal.name === 'party') {
          assert.ok(description.includes('[["guests"]]'));
          assert.match(description, /Warehouse stock only/);
          assert.match(description, /tables/);
          assert.match(description, /totalJPY/);
          assert.doesNotMatch(description, /booking/);
        }
        if (proposal.name === 'page') {
          // A dynamic input schema is read once for this review and kept fresh across requests.
          assert.equal(conversions, 1);
          assert.ok(description.includes('Opaque page token ' + cursorSchemas));
        }
        if (step === 'revoke') {
          context.allowed = false;
          step = 'accept';
        }
      }
      if (step === '$next' || step === '$items') {
        const pages = prompt.filter(m => m.role === 'tool').map(m => m.content[0].output.value);
        step = step === '$next' ? ['page', { cursor: pages.at(-1).nextCursor }] : pages.flatMap(p => p.items).join(',');
      }
      if (step === '$party') step = ['tables', { guests: prompt.at(-1).content[0].output.value[0].guests }];
      if (step === '$result') {
        const result = prompt.at(-1).content[0].output.value;
        step = String(result.totalJPY ?? result.amount ?? result[0]);
      }
      const truncated = step === '$truncatedAccept';
      const malformed = step === '$invalidJson';
      if (truncated) step = 'accept';
      if (malformed) step = ['tables'];
      const part = Array.isArray(step)
        ? {
            type: 'tool-call',
            toolCallId: 't',
            toolName: step[0],
            input: malformed ? '{' : JSON.stringify(step[1]),
          }
        : { type: 'text', text: step };
      return {
        content: tools ? [part] : [{ type: 'reasoning', text: 'private' }, part],
        finishReason: { unified: truncated ? 'length' : Array.isArray(step) ? 'tool-calls' : 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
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
  const agent = createAgent({
    model: selected,
    reviewer: scenario.reviewer,
    limits: scenario.maxSteps === undefined ? undefined : { maxSteps: scenario.maxSteps },
    timeZone: scenario.timeZone,
    logger,
    tools: scenario.expenses
      ? Object.fromEntries(Object.entries(scenario.expenses).map(([name, values]) => [name, expense(name, ...values)]))
      : { tables, booking, page, party, warehouse },
  });
  const run = (async () => {
    const reply = agent.stream(question, {
      context,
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
      assert.equal(result.output, text);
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
    assert.deepEqual(
      logs.filter(e => e.verdict).map(e => e.verdict),
      ['arguments', 'accept'],
    );
    assert.equal(logs.at(-1).totalTokens, 10);
    assert.equal(logs[4].tool, 'tables');
    assert.ok(logs.every(e => e.durationMs >= 0));
    assert.doesNotMatch(JSON.stringify(logs), /guests|20000|private|four|mutated/);
  }
  if (expectedEvents) assert.deepEqual(events, expectedEvents);
  assert.deepEqual(calls, expected);
  assert.equal(steps.length, 0);
  if (clock) clock.mock.restore();
  if (scenario.tiers) assert.deepEqual(scenario.tiers, []);
}
console.log('TypeScript', cases.length, 'shared cases passed');

// Each question has its own counter, even when the same agent is busy or the thread is reused.
{
  const model = {
    async doGenerate({ tools }) {
      const usage = { inputTokens: { total: 1 }, outputTokens: { total: 0 } };
      if (!tools) return { usage, content: [{ type: 'text', text: 'accept' }] };
      if (!tools.length) return { usage, content: [{ type: 'text', text: '19:00 is open' }] };
      return { usage, content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }] };
    },
  };
  for (const maxSteps of [0, -1, 256, 1.5, NaN, Infinity, true, false, '2', null])
    assert.throws(() => createAgent({ model, limits: { maxSteps } }), /maxSteps/);
  for (const limits of [1, [], null, { max_steps: 1 }]) assert.throws(() => createAgent({ model, limits }), TypeError);
  assert.throws(() => createAgent({ model, maxSteps: 1 }), /maxSteps/);
  createAgent({ model, limits: { maxSteps: 255 } });

  const limits = { maxSteps: 1 };
  const agent = createAgent({ model, tools: { tables }, limits });
  limits.maxSteps = 2;
  const storage = memoryStorage();
  const [first, parallel] = await Promise.all([agent.run('First', { storage }), agent.stream('Parallel').result]);
  const next = await agent.run('Next', { storage, threadId: first.threadId });
  for (const reply of [first, parallel, next]) assert.equal(reply.usage.requests, 3);
  calls.length = 0;
  await assert.rejects(agent.run('Budget', { tokenBudget: 2 }), { reason: 'limit', limitReason: 'token_budget' });
  assert.deepEqual(calls, [4]);
}

// The review or the generation after a read may be the first oversized request.
// A result that exceeds the separate runtime evidence cap has no model limit reason.
for (const [query, size, expected, reason] of [
  ['q'.repeat(13200), 0, ['generate'], 'request_size'],
  ['q', 13200, ['generate', 'review', 'read'], 'request_size'],
  ['q', 20000, ['generate', 'review', 'read'], undefined],
]) {
  const events = [];
  const { turn: result, logger } = diagnostics();
  const agent = createAgent({
    logger,
    model: {
      async doGenerate({ tools }) {
        events.push(tools ? 'generate' : 'review');
        const part = tools
          ? { type: 'tool-call', toolName: 'lookup', input: JSON.stringify({ query }) }
          : { type: 'text', text: 'accept' };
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

// A malformed review charge must not buy another model request.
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
              : [{ type: 'text', text: 'intent' }],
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
    execute: () => 1,
  });
  let requests = 0;
  const model = {
    async doGenerate({ prompt }) {
      if (++requests === 1)
        return { content: [{ type: 'tool-call', toolName: 'lookup', input: '{"ids":[1],"amounts":[2]}' }] };
      if (requests === 2) {
        const { description } = JSON.parse(prompt.at(-1).content[0].text);
        assert.match(description, /Chosen IDs/);
        assert.doesNotMatch(description, /Original units|Default count/);
      }
      return { content: [{ type: 'text', text: requests === 2 ? 'accept' : 'done' }] };
    },
  };
  assert.equal((await createAgent({ model, tools: { lookup } }).run('Read')).output, 'done');
}
