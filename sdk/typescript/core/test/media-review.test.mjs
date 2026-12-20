import { createAgent } from '@agent-inside/core';
import { sdkOptions } from '../../../../test/model-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4 } from 'ai/test';

import { tool } from '@agent-inside/core';
import { z } from 'zod';
import { actionSdk } from './action-fixture.mjs';

const content = [
  { type: 'image', mediaType: 'image/png', data: new Uint8Array([87, 88, 89, 90]) },
  { type: 'text', text: 'Reserve the item in the photo.' },
  { type: 'audio', mediaType: 'audio/wav', data: new Uint8Array([3, 4]) },
];

function setup(reviewMedia) {
  const log = [],
    actions = [],
    events = [];
  const provider = {
    ...actionSdk(log),
    media: { stock: { mediaTypes: ['image/png', 'audio/wav', 'application/pdf'], maxBytes: 32 } },
    reviewMedia,
  };
  const reserve = tool({
    kind: 'action',
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    approval() {
      actions.push('approve');
      return 'not_required';
    },
    preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
    execute() {
      actions.push('write');
      return { ok: true };
    },
  });
  const agent = createAgent({
    ...sdkOptions(provider),
    tools: { reserve },
  });
  return { agent, actions, log, events };
}

const rule = { mediaTypes: ['image/png', 'audio/wav'], maxBytes: 6 };

test('only the selected reviewer sees a copy before the operation', async () => {
  const reviews = [];
  const { agent, actions, log, events } = setup({
    ...rule,
    async decide(input) {
      reviews.push(structuredClone(input));
      input.media[0].data.fill(0);
      return { answers: { review: { type: 'choice', choice: 'accept' } }, tokens: 7 };
    },
  });
  const thread = agent.thread();
  const result = await thread.run({ content }, { onEvent: event => events.push(event) });
  assert.equal(result.finishReason, 'completed');
  assert.deepEqual(actions, ['approve', 'write']);
  assert.deepEqual(
    reviews.map(input => input.media),
    [content],
  );
  assert.ok(reviews[0].state.proposal.calls);
  assert.deepEqual([...content[0].data], [87, 88, 89, 90]);
  assert.deepEqual(
    result.usage.calls.filter(c => c.stage === 'review').map(c => c.tokens),
    [7],
  );
  const later = await thread.run('Was that done?');
  assert.equal(later.finishReason, 'completed');
  assert.equal(reviews.length, 1);
  assert.doesNotMatch(
    JSON.stringify([events, log.filter(entry => !Array.isArray(entry))]),
    /image\/png|audio\/wav|V1hZWg/,
  );
});

test('media review refuses MIME mismatches, files and oversized inputs before any provider work', async () => {
  const { agent, actions, log } = setup({
    mediaTypes: ['image/png', 'application/pdf'],
    maxBytes: 8,
    decide: assert.fail,
  });
  for (const parts of [
    content,
    [...content.slice(0, 1), { ...content[0], type: 'file', mediaType: 'application/pdf' }],
    [content[0], content[0], content[0]],
  ]) {
    await assert.rejects(agent.run({ content: parts }), /reviewer/);
  }
  assert.deepEqual([log, actions], [[], []]);
});

for (const unsupported of [true, false]) {
  test('SDK reviewer ' + (unsupported ? 'cannot approve ignored files' : 'sees ordered file parts'), async () => {
    const prompts = [];
    const model = new MockLanguageModelV4({
      modelId: 'review',
      async doGenerate({ prompt }) {
        prompts.push(prompt);
        return {
          content: [{ type: 'text', text: '{"review":"accept"}' }],
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 3 }, outputTokens: { total: 1 } },
          warnings: unsupported ? [{ type: 'unsupported', feature: 'file' }] : [],
        };
      },
    });
    const { agent, actions } = setup({ ...rule, decide: model });
    const result = await agent.run({ content });
    const parts = prompts[0].at(-1).content;
    assert.doesNotMatch(parts[0].text, /image\/png|audio\/wav|V1hZWg/);
    assert.deepEqual(
      parts.slice(1).map(p => p.mediaType ?? p.text),
      ['image/png', content[1].text, 'audio/wav'],
    );
    assert.equal(result.usage.calls.find(c => c.stage === 'review').tokens, 4);
    assert.equal(result.finishReason === 'completed', !unsupported);
    assert.deepEqual(actions, unsupported ? [] : ['approve', 'write']);
  });
}

for (const tokens of [496, 700, undefined]) {
  test('final media review stops at the limit or on missing usage: ' + tokens, async () => {
    const model = new MockLanguageModelV4({
      modelId: 'stock',
      async doGenerate() {
        return {
          content: [{ type: 'text', text: 'Red.' }],
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      },
    });
    const agent = createAgent({
      ...sdkOptions({
        ...actionSdk([]),
        models: { routine: model, reasoning: model, advanced: model },
        media: { stock: rule },
        reviewMedia: {
          ...rule,
          async decide() {
            const usage = tokens === undefined ? { tokens: 0, usageStatus: 'unknown' } : { tokens };
            return { answers: { review: { type: 'choice', choice: 'accept' } }, ...usage };
          },
        },
      }),
      tools: {},
    });
    const result = await agent.run({ content }, { limits: { tokenBudget: 500 } });
    assert.equal(result.finishReason, 'budget_exceeded');
    assert.equal(result.usage.totalTokens, tokens === undefined ? null : 4 + tokens);
  });
}

test('text-only reviewers reject original media before dispatch or action', async t => {
  const { workersJev, vercelDecisions, openRouterJev } =
    await import('../../../../examples/typescript/support/decisions.mjs');
  const request = t.mock.fn(async () => {
    throw new Error('Unexpected provider request');
  });
  t.mock.method(globalThis, 'fetch', request);
  for (const decide of [
    workersJev({ run: request }, 'gateway'),
    vercelDecisions('mock'),
    openRouterJev({ create: request }),
  ]) {
    await assert.rejects(decide({ questions: {}, state: {}, media: content }), /requires text input/);
    const { agent, actions } = setup({ ...rule, decide });
    const result = await agent.run({ content });
    assert.notEqual(result.finishReason, 'completed');
    assert.deepEqual(actions, []);
  }
  assert.equal(request.mock.callCount(), 0);
});
