import { test } from 'node:test';
import assert from 'node:assert/strict';
import { direct } from './direct.mjs';
import { replay } from '../../eval/replay.mjs';

function run(maxTokens, overrides = {}) {
  const provider = replay({ next: () => ({ text: 'done' }) }, true);
  return direct({
    provider,
    question: 'ready?',
    tools: {},
    limits: { maxSteps: 2, maxTokens },
    signal: new AbortController().signal,
    ...overrides,
  });
}

test('zero remaining tokens skip classification and generation', async () => {
  const result = await run(0, { routing: assert.fail });
  assert.equal(result.errorCode, 'budget_exceeded');
  assert.equal(result.usage.totalTokens, 0);
});

test('a reported overrun preserves actual tokens and stops subsequent calls', async () => {
  const result = await run(1);
  assert.equal(result.errorCode, 'budget_exceeded');
  assert.equal(result.usage.totalTokens, 67);
  assert.equal((await run(200)).text, 'done');
});

test('invalid limits and cancellation fail before classification', async () => {
  await assert.rejects(run(-1, { routing: assert.fail }), /invalid_limit/);
  await assert.rejects(run(10, { routing: assert.fail, signal: AbortSignal.abort() }), { name: 'AbortError' });
});
