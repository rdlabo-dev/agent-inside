import { threadSnapshot } from '../dist/context/snapshot.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../dist/context/conversation.js';

import { ToolKind, createAgent } from '@agent-inside/core';
import { decisions } from '@agent-inside/core/ai-sdk';
import { MockLanguageModelV4 } from 'ai/test';

test('model decisions keep usage for both valid and invalid choices', async () => {
  for (const choice of ['accept', 'wrong']) {
    const model = new MockLanguageModelV4({
      modelId: 'reviewer',
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ review: choice }) }],
        finishReason: { unified: 'stop' },
        usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
        warnings: [],
      }),
    });
    const decide = decisions(model);
    const result = await decide({
      state: {},
      questions: {
        review: {
          type: 'choice',
          instructions: 'Check',
          criteria: { accept: 'yes', reject: 'no' },
        },
      },
    });
    assert.equal(result.tokens, 7);
    assert.equal(result.answers?.review.choice, choice === 'accept' ? choice : undefined);
  }
});

import { tool } from '@agent-inside/core';
import { bindTools, pageToolResult } from '@agent-inside/core/tools';
import { z } from 'zod';

function completion(part) {
  return {
    content: [part],
    finishReason: { unified: part.type === 'text' ? 'stop' : 'tool-calls' },
    usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
    warnings: [],
  };
}

test('registered reads preserve visibility and history boundaries when access changes', async () => {
  const stock = tool({ description: 'Check stock', enabled: ctx => ctx.allowed, execute: assert.fail });
  const identity = value => value;
  for (const entry of [
    { tool: stock, retain: identity },
    { tool: stock, references: identity },
    { tool: bindTools({ stock }).stock, retain: identity, references: identity },
  ]) {
    assert.throws(() => createAgent({ model: 'test', tools: { stock: entry } }), /Register application tools/);
  }
  const seen = [];
  const keys = [];
  const saved = new Map();
  const agent = createAgent({
    model: new MockLanguageModelV4({
      modelId: 'local',
      async doGenerate({ tools }) {
        seen.push(!!tools?.some(t => t.name === 'stock'));
        return completion({ type: 'text', text: 'Ready' });
      },
    }),
    decide: async () => ({
      tokens: 1,
      answers: { difficulty: { type: 'choice', choice: 'routine', confidence: 1 } },
    }),
    tools: { stock },
    storage: {
      async load(key) {
        keys.push(JSON.parse(key).tools);
        return saved.get(key);
      },
      async save(key, state) {
        saved.set(key, state);
      },
    },
  });
  const thread = agent.thread();
  for (const allowed of [true, false]) {
    const result = await (allowed ? thread : agent.thread()).run('Hello', { context: { allowed } });
    assert.equal(result.finishReason, 'completed');
  }
  assert.equal((await thread.run('Again', { context: { allowed: false } })).errorCode, 'thread_not_found');
  assert.deepEqual(seen, [true, false]);
  assert.deepEqual(keys, [['stock'], [], []]);
});

test('steering before the first generation invalidates the original read selection', async () => {
  const { localProvider } = await import('../../../../examples/typescript/support/local-provider.mjs');
  const seen = [];
  const model = new MockLanguageModelV4({
    modelId: 'local',
    async doGenerate({ tools, toolChoice, prompt }) {
      seen.push({ names: tools?.map(tool => tool.name), choice: toolChoice?.type, prompt });
      return completion({ type: 'text', text: 'Ready' });
    },
  });
  const read = description => tool({ kind: ToolKind.Read, description, inputSchema: z.object({}), execute: () => 1 });
  const agent = createAgent({
    model,
    decide: localProvider.decide,
    tools: { stock: read('Check stock'), sales: read('Check sales') },
  });
  const stream = agent.runStreamed('Check stock');
  assert.equal(stream.steer('Check sales instead'), true);
  const turn = await stream.result;
  assert.match(JSON.stringify(seen[0].prompt), /Check sales instead/);
  assert.ok(seen[0].names.includes('sales'));
  assert.notEqual(seen[0].choice, 'required');
  assert.equal(turn.finishReason, 'completed');
});

test('routing honors confidence and allows a selected read to finish paging without forcing another call', async () => {
  for (const [confidence, stable] of [
    [1, false],
    [1, true],
    [0.3, false],
    [null, false],
  ]) {
    const decide = decisions(
      new MockLanguageModelV4({
        modelId: 'judge',
        doGenerate: async ({ responseFormat }) =>
          completion({
            type: 'text',
            text: JSON.stringify(
              responseFormat.schema.properties.difficulty
                ? { difficulty: { choice: 'routine', confidence }, read: { choice: 'stock', confidence } }
                : { review: 'accept' },
            ),
          }),
      }),
    );
    const seen = [];
    let cursor = null;
    let count = 0;
    function model(modelId) {
      return new MockLanguageModelV4({
        modelId,
        async doGenerate({ tools, toolChoice }) {
          seen.push({ modelId, names: tools?.map(t => t.name) ?? [], choice: toolChoice?.type });
          return completion(
            count === 2 || !tools?.length
              ? { type: 'text', text: 'done' }
              : {
                  type: 'tool-call',
                  toolName: 'stock',
                  toolCallId: crypto.randomUUID(),
                  input: JSON.stringify({ cursor }),
                },
          );
        },
      });
    }
    const stock = tool({
      kind: ToolKind.Read,
      description: 'Look up stock',
      inputSchema: z.object({ cursor: (stable ? z.number() : z.string()).nullable() }),
      async execute(input) {
        count++;
        const page = stable
          ? { text: 'a'.repeat(1024), nextOffset: input.cursor == null ? 1024 : null }
          : await pageToolResult(['a'.repeat(9500)], input.cursor);
        cursor = stable ? page.nextOffset : page.nextCursor;
        return page;
      },
    });
    const agent = createAgent({
      model: { routine: model('cheap'), reasoning: model('mid'), advanced: model('top') },
      decide,
      tools: { stock },
    });
    const turn = await agent.run('list stock');
    assert.equal(turn.finishReason, 'completed');
    assert.equal(seen[0].modelId, confidence === 1 ? 'cheap' : 'mid');
    assert.equal(count, 2);
    assert.deepEqual(seen[1].names, ['stock']);
    assert.notEqual(seen[1].choice, 'required');
    assert.deepEqual(seen[2].names, ['stock']);
    assert.notEqual(seen[2].choice, 'required');
  }
});

test('aborting a turn cancels the decision request before any generation', async () => {
  const controller = new AbortController();
  let generated = 0;
  let cancelled = false;
  const decide = decisions(
    new MockLanguageModelV4({
      modelId: 'judge',
      async doGenerate({ abortSignal }) {
        controller.abort();
        cancelled = abortSignal?.aborted;
        throw controller.signal.reason;
      },
    }),
  );
  const model = new MockLanguageModelV4({
    async doGenerate() {
      generated++;
      throw new Error();
    },
  });
  const agent = createAgent({
    model,
    decide,
  });
  await agent.run('hello', { signal: controller.signal });
  assert.equal(cancelled, true);
  assert.equal(generated, 0);
});

test('a comparison uses all three current pages and no superseded records', async () => {
  for (const changed of [false, true]) {
    const records = Array.from({ length: 100 }, (_, id) => ({
      id,
      label: 'x'.repeat(150),
      price: id === 0 ? 1 : id === 99 ? 99 : 50,
    }));
    let count = 0;
    const prompts = [];
    const model = new MockLanguageModelV4({
      modelId: 'inventory',
      async doGenerate({ prompt }) {
        prompts.push(JSON.stringify(prompt));
        const pages = prompt.filter(m => m.role === 'tool').flatMap(m => m.content.map(p => p.output.value));
        const cursor = pages.at(-1)?.nextCursor ?? null;
        if (!pages.length || cursor)
          return completion({
            type: 'tool-call',
            toolName: 'stock',
            toolCallId: crypto.randomUUID(),
            input: JSON.stringify({ cursor }),
          });
        const rows = JSON.parse(pages.map(p => p.text).join(''));
        return completion({ type: 'text', text: [rows.length, rows[0].price, rows.at(-1).price].join('/') });
      },
    });
    const stock = tool({
      kind: ToolKind.Read,
      description: 'Look up stock',
      inputSchema: z.strictObject({}),
      paginate: true,
      async execute() {
        count++;
        return changed && count === 1 ? ['obsolete', ...records] : records;
      },
    });
    async function decide({ questions }) {
      return {
        tokens: 1,
        answers: Object.fromEntries(
          Object.keys(questions).map(key => [
            key,
            {
              type: 'choice',
              choice: key === 'difficulty' ? 'routine' : key === 'read' ? 'stock' : 'accept',
              confidence: 1,
            },
          ]),
        ),
      };
    }
    const agent = createAgent({
      model,
      decide,
      tools: { stock },
    });
    const turn = await agent.run('Compare the first and last prices', changed ? { limits: { maxSteps: 5 } } : {});
    assert.equal(turn.text, '100/1/99');
    assert.equal(count, changed ? 4 : 3);
    assert.doesNotMatch(prompts.at(-1), /obsolete|outputOmitted/);
  }
});

test('durable snapshots retain the pending and recent pairs after a checkpoint', () => {
  const messages = Array.from({ length: 10 }, (_, i) => '🍷'.repeat(513) + i);
  const checkpoint = { through: '1', summary: 'old', constraints: ['Red only'] };
  const state = threadSnapshot.decode(threadSnapshot.encode(snapshot({ messages }, checkpoint)));
  assert.deepEqual(state.checkpoint, checkpoint);
  assert.deepEqual([...state.pending, ...state.recent], messages.slice(2));
  assert.equal(Array.from(state.history.messages.at(-1)).length, 512);
  for (const constraints of [Array(9).fill('red'), ['x'.repeat(1025)], ['']])
    assert.throws(
      () => threadSnapshot.encode(snapshot({ messages }, { ...checkpoint, constraints })),
      /Invalid thread snapshot/,
    );
});
