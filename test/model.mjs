import { capture } from './turn.mjs';
import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

// An obsolete review override must never silently select a different provider.
assert.throws(() => createAgent({ model: {}, async decide() {} }), /reviewer/);
class Config {
  model = {};
  async decide() {}
}
assert.throws(() => createAgent(new Config()), /reviewer/);
assert.throws(() => createAgent(Object.create({ model: {}, storage: {} })), /storage/);
await assert.rejects(createAgent({ model: {} }).run('Look', Object.create({ images: [] })), /files/);
assert.throws(() => createAgent({ model: { async decide() {} } }), /reviewer/);

const files = [
  { mediaType: 'IMAGE/PNG', data: Uint8Array.of(1, 2, 3) },
  new File(['a'], 'first.wav', { type: 'audio/wav' }),
  new Blob(['b'], { type: 'audio/mpeg' }),
  new File(['c'], 'invoice.pdf', { type: 'application/pdf' }),
  { mediaType: 'application/pdf', data: Uint8Array.of(4), filename: 'report.pdf' },
];
const output = z.object({ total: z.int() });
let count = 0;
const storage = memoryStorage();
const model = {
  async doGenerate({ prompt, tools, responseFormat }) {
    count++;
    if (count === 1 || count === 5) {
      assert.ok(!JSON.stringify(prompt).includes('image/png'));
      assert.equal(responseFormat, undefined);
      return { content: [{ type: 'text', text: 'next' }] };
    }
    const attached = prompt.filter(m => m.role === 'user' && m.content.some(p => p.type === 'file'));
    assert.equal(attached.length, 1);
    const text = attached[0].content[0].text;
    if (tools) assert.equal(text, 'How much?');
    else {
      const [data, instruction] = text.split('\n');
      assert.ok(instruction);
      const review = JSON.parse(data);
      assert.equal(review.agentBrief, 'Answer in JSON');
      assert.ok(!prompt[0].content.includes(review.agentBrief));
      assert.equal(review.question, 'How much?');
      assert.deepEqual(review.history, [{ user: 'Hello', assistant: 'next' }]);
    }
    const file = attached[0].content[1];
    assert.deepEqual(file.data.data, Uint8Array.of(1, 2, 3));
    assert.equal(file.mediaType, 'image/png');
    assert.deepEqual(
      attached[0].content.slice(2).map(p => [p.mediaType, p.filename, p.data.data[0]]),
      [
        ['audio/wav', 'first.wav', 97],
        ['audio/mpeg', undefined, 98],
        ['application/pdf', 'invoice.pdf', 99],
        ['application/pdf', 'report.pdf', 4],
      ],
    );
    file.data.data.fill(0);
    if (tools) assert.equal(responseFormat.schema.properties.total.type, 'integer');
    else assert.equal(responseFormat, undefined);
    const part =
      count === 2
        ? { type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }
        : { type: 'text', text: tools ? '{"total":20000,"extra":1}' : 'accept' };
    return { content: [part], usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } } };
  },
};
const { turn, logger: diagnostics } = capture();
const thread = createAgent({ logger: diagnostics, model, tools: { tables } });
const hello = await thread.run('Hello', { storage });
const { threadId } = hello;
assert.equal(hello.output, 'next');
const answer = await thread.run('How much?', { threadId, storage, files, output, instructions: 'Answer in JSON' });
assert.deepEqual(answer.output, { total: 20000 });
assert.equal(turn.totalTokens, 9);
assert.deepEqual(calls, [4]);
assert.ok(!/extra|image\/png/.test(JSON.stringify(await storage.load(threadId))));
assert.equal((await thread.run('Next', { threadId, storage })).output, 'next');
const replies = ['{}', '{"total":20000}'];
const repair = createAgent({
  tools: { tables },
  model: {
    async doGenerate({ tools }) {
      assert.equal(tools.length, replies.length - 1);
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  },
});
assert.deepEqual((await repair.run('price', { output })).output, { total: 20000 });
// A host validator failure cannot be repaired by another model call.
let attempts = 0;
const valid = createAgent({
  model: {
    async doGenerate() {
      attempts++;
      return { content: [{ type: 'text', text: '{"total":1}' }] };
    },
  },
});
const broken = output.refine(() => {
  throw new Error('validator failed');
});
await assert.rejects(valid.run('price', { output: broken }), Error);
assert.equal(attempts, 1);
for (const text of ['{"total":"1"}', 'bad', '']) {
  const agent = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text }] };
      },
    },
  });
  await assert.rejects(agent.run('price', { output }), Error);
}
assert.equal(count, 5);
const bulk = createAgent({
  model: {
    async doGenerate({ prompt }) {
      const parts = prompt[1].content.slice(1);
      assert.equal(parts.length, 18);
      assert.equal(parts[0].data.data.length, 4194305);
      return { content: [{ type: 'text', text: 'ok' }] };
    },
  },
});
assert.equal(
  (
    await bulk.run('bulk', {
      files: [{ mediaType: 'image/png', data: new Uint8Array(4194305) }, ...Array(17).fill(files[0])],
    })
  ).output,
  'ok',
);
await assert.rejects(bulk.run('bad', { files: [new Blob(['x'])] }), /media type/);

for (const filename of ['', '  ', '\u0085', '\u001c', 123, null])
  await assert.rejects(bulk.run('bad', { files: [{ ...files[0], filename }] }), /filename/);
await assert.rejects(bulk.run('bad', { files: [new File(['x'], '', { type: 'image/png' })] }), /filename/);

// A host can supply public screen data without exposing private services.
{
  const seen = [];
  const agent = createAgent({
    tools: { tables },
    model: {
      async doGenerate({ prompt }) {
        seen.push(JSON.stringify(prompt));
        if (seen.length === 1) return { content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }] };
        return { content: [{ type: 'text', text: '20000' }] };
      },
    },
    async reviewer({ messages, instructions, criteria }) {
      assert.ok(criteria.accept);
      seen.push(JSON.stringify({ messages, instructions }));
      return { choice: 'accept', tokens: 2 };
    },
  });
  const result = await agent.run('For these guests?', {
    storage,
    instructions: 'Quote in JPY',
    ephemeral: { screen: 'Table-42' },
    context: { key: 'private-key' },
  });
  assert.equal(result.output, '20000');
  assert.equal(seen.length, 3);
  for (const input of seen) {
    assert.match(input, /Quote in JPY/);
    assert.match(input, /Table-42/);
    assert.doesNotMatch(input, /private-key/);
  }
  const threadId = result.threadId;
  assert.doesNotMatch(JSON.stringify(await storage.load(threadId)), /Table-42|Quote in JPY/);
  await assert.rejects(agent.run('Again', { threadId, storage, prior: [['spoof', 'history']] }), TypeError);
  await assert.rejects(agent.run('Again', { threadId, storage, ephemeral: { text: 'a'.repeat(16384) } }), Error);

  assert.equal(seen.length, 3);
  await agent.run('Again', { threadId, storage });
  assert.doesNotMatch(seen.at(-1), /Table-42|Quote in JPY/);
  await agent.run('And me?', { prior: [['Prior request', 'Prior answer']] });
  assert.match(seen.at(-1), /Prior answer/);
  const rules = '業'.repeat(8192);
  assert.equal((await agent.run('Rules', { instructions: rules })).status, 'completed');
  assert.ok(seen.at(-1).includes(rules));
}

// An independent reviewer can reject a call. Its usage counts before a retry.
{
  const model = {
    async doGenerate() {
      return {
        content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }],
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      };
    },
  };
  calls.length = 0;
  const reviewer = {
    async doGenerate({ tools }) {
      assert.equal(tools, undefined);
      return {
        content: [{ type: 'text', text: 'arguments' }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  };
  const { turn, logger } = capture();
  await assert.rejects(
    createAgent({ logger, model, reviewer, tools: { tables } }).run('How many?', { tokenBudget: 5 }),
    Error,
  );
  assert.equal(turn.limitReason, 'token_budget');
  assert.equal(turn.totalTokens, 5);
  const incomplete = createAgent({
    model,
    tools: { tables },
    reviewer: {
      async doGenerate() {
        return { content: [{ type: 'text', text: 'accept' }], warnings: [{ type: 'unsupported', feature: 'mp3' }] };
      },
    },
  });
  await assert.rejects(incomplete.run('Seats?', { files }), Error);
  assert.deepEqual(calls, []);
  const textReview = async () => assert.fail('Image was sent to a text reviewer');
  const vision = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text: 'four' }] };
      },
    },
    reviewer: textReview,
  });
  assert.equal((await vision.run('Seats?', { files })).output, 'four');
  const textOnly = createAgent({
    model: {
      async doGenerate() {
        assert.fail('Unreviewable request reached the model');
      },
    },
    tools: { tables },
    reviewer: textReview,
  });
  await assert.rejects(textOnly.run('Seats?', { files, output: z.string() }), /object output/);
  await assert.rejects(textOnly.run('Seats?', { files }), Error);
  assert.deepEqual(calls, []);
}

// Review the submitted arguments and apply asynchronous transforms once.
{
  let transforms = 0;
  const seats = tool({
    description: 'Include the host',
    inputSchema: z.object({
      guests: z.int().transform(async n => {
        transforms++;
        return n + 1;
      }),
    }),
    outputSchema: z.int(),
    execute: ({ guests }) => guests,
  });
  const replies = [
    { type: 'tool-call', toolName: 'seats', input: '{"guests":2}' },
    { type: 'text', text: 'accept' },
    { type: 'text', text: '3 seats' },
    { type: 'text', text: 'accept' },
  ];
  const model = {
    async doGenerate({ prompt }) {
      if (replies.length === 3) assert.match(prompt.at(-1).content[0].text, /"guests":2/);
      if (replies.length === 2) assert.equal(prompt.at(-1).content[0].output.value, 3);
      return { content: [replies.shift()] };
    },
  };
  const answer = await createAgent({ model, tools: { seats } }).run('How many seats for two guests plus the host?');
  assert.equal(answer.output, '3 seats');
  assert.equal(transforms, 1);
}

// Invalid arguments cannot satisfy a structured response contract.
{
  let attempts = 0;
  const model = {
    async doGenerate() {
      attempts++;
      return { content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":"four"}' }] };
    },
  };
  await assert.rejects(createAgent({ model, tools: { tables } }).run('Draft a booking', { output }), Error);
  assert.equal(attempts, 1);
}

{
  const trace = [];
  function provider(tier) {
    return {
      async doGenerate({ prompt, tools }) {
        trace.push(tier);
        if (!tools.length) {
          assert.equal(prompt.length, 2);
          const question = prompt[1].content[0].text;
          const choice = question === 'Plan a week' ? 'advanced' : 'routine';
          return {
            content: [{ type: 'text', text: JSON.stringify({ tier: choice, confidence: 1 }) }],
            usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
          };
        }
        if (prompt.some(m => m.role === 'tool') || tier === 'advanced')
          return { content: [{ type: 'text', text: tier }] };
        return { content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }] };
      },
    };
  }
  const single = createAgent({ model: provider('advanced'), tools: { tables } });
  assert.equal((await single.run('Plan a week')).output, 'advanced');
  assert.deepEqual(trace, ['advanced']);
  trace.length = 0;

  const model = { routine: provider('routine'), reasoning: provider('reasoning'), advanced: provider('advanced') };
  const routine = { ...model.routine, async decide() {} };
  assert.throws(() => createAgent({ model: { ...model, routine } }), /reviewer/);
  const agent = createAgent({
    model,
    tools: { tables },
    reviewer: {
      async doGenerate() {
        return { content: [{ type: 'text', text: trace.length === 2 ? 'intent' : 'accept' }] };
      },
    },
  });
  const storage = memoryStorage();
  const result = await agent.run('Tables for four?', { storage });
  assert.equal(result.output, 'reasoning');
  assert.equal((await agent.run('Plan a week', { storage, threadId: result.threadId })).output, 'advanced');
  assert.deepEqual(trace, ['routine', 'routine', 'reasoning', 'reasoning', 'routine', 'advanced']);
  await assert.rejects(agent.run('Tables for four?', { tokenBudget: 3 }), { limitReason: 'token_budget' });
  assert.equal(trace.length, 7);
}
