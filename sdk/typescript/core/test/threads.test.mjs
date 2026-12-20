import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgent, memoryThreadStore, tool } from '@agent-inside/core';
import { localProvider } from '../../../../examples/typescript/support/local-provider.mjs';
import { z } from 'zod';
import { lockedStore } from './action-fixture.mjs';

const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };

test('thread handles snapshot their owner and distinguish delimiters in scope keys', async () => {
  const transport = async () => ({
    status: 'calls',
    calls: [{ name: 'answer_question', args: { message: 'ok' } }],
    tokens: 1,
  });
  const agent = createAgent({ model: { models, decide: localProvider.decide, transport } }).threads({
    conversations: memoryThreadStore(),
  });
  const scope = ['a/b', 'c'];
  const thread = agent.thread({ scope });
  scope[0] = 'changed';
  assert.equal((await thread.run('private')).text, 'ok');
  for (const owner of [['a', 'b/c'], scope, ['a/b', 'other']]) {
    const foreign = await agent.thread({ id: thread.id, scope: owner }).run('foreign');
    assert.equal(foreign.errorCode, 'thread_not_found');
  }
  assert.equal((await agent.thread({ id: thread.id, scope: ['a/b', 'c'] }).run('next')).text, 'ok');
});

const stages = ['classify', 'generate', 'review', 'tool'];
for (const stage of stages) {
  test('aborting on ' + stage + ' prevents that operation', async () => {
    const controller = new AbortController();
    const started = [];
    const stock = tool({
      kind: 'read',
      description: 'Stock',
      inputSchema: z.object({}),
      execute: () => started.push('tool'),
    });
    const model = {
      models,
      decide(input) {
        started.push(input.questions.difficulty ? 'classify' : 'review');
        return localProvider.decide(input);
      },
      async transport() {
        started.push('generate');
        return { status: 'calls', calls: [{ name: 'stock', args: {} }], tokens: 1 };
      },
    };
    const result = await createAgent({ model, tools: { stock } }).run('stock?', {
      signal: controller.signal,
      onEvent(event) {
        if ((event.type === 'tool.started' ? 'tool' : event.stage) === stage) controller.abort();
      },
    });
    assert.equal(result.finishReason, 'cancelled');
    assert.deepEqual(started, stages.slice(0, stages.indexOf(stage)));
  });
}

test('incomplete usage stays unknown across thread replies, SSE and completion events', async () => {
  const transport = async () => ({
    status: 'calls',
    calls: [{ name: 'answer_question', args: { message: 'ok' } }],
    tokens: 7,
    inputTokens: 7,
    usageStatus: 'unknown',
  });
  const thread = createAgent({ model: { models, decide: localProvider.decide, transport } }).thread();
  const events = [];
  const run = thread.runStreamed('red', { onEvent: event => events.push(event) });
  assert.match(await (await run.toResponse()).text(), /"totalTokens":null/);
  assert.equal(events.at(-1).totalTokens, null);
  for (const result of [await run.result, await thread.run('again')]) {
    assert.equal(result.finishReason, 'completed');
    assert.equal(result.usage.totalTokens, null);
    assert.equal((await result.toResponse().json()).meta.usage.totalTokens, null);
  }
});

test('large read results stay in thread storage but are bounded for generation', async () => {
  const conversations = lockedStore();
  const data = 'x'.repeat(256 * 1024);
  const stock = tool({ kind: 'read', description: 'Stock', inputSchema: z.object({}), execute: () => ({ data }) });
  const prompts = [];
  const reviews = [];
  const model = {
    models,
    decide(input) {
      if (input.questions.review) reviews.push(JSON.stringify(input.state));
      return localProvider.decide(input);
    },
    async transport({ input }) {
      prompts.push(JSON.stringify(input));
      const call =
        prompts.length === 1
          ? { name: 'stock', args: {} }
          : { name: 'answer_question', args: { message: 'Narrow the search' } };
      return { status: 'calls', calls: [call], tokens: 1 };
    },
  };
  const agent = createAgent({ model, tools: { stock } }).threads({ conversations });
  assert.equal((await agent.thread({ scope: ['owner'] }).run('stock?')).text, 'Narrow the search');
  assert.equal(reviews.length, 1);
  assert.match(prompts[1], /outputOmitted/);
  assert.ok(prompts[1].length < 4096);
  assert.ok(JSON.stringify(conversations.rows.values().next().value).includes(data));
});
