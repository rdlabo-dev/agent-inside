import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';

// Script only the model. An accepting reviewer cannot approve a write.
const model = new MockLanguageModelV4({
  modelId: 'offline',
  async doGenerate({ tools }) {
    return {
      content: tools
        ? [{ type: 'tool-call', toolCallId: 'one', toolName: 'reserve', input: '{"guests":4}' }]
        : [{ type: 'text', text: 'accept' }],
      finishReason: { unified: tools ? 'tool-calls' : 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 2, text: 2, reasoning: 0 },
      },
      warnings: [],
    };
  },
});
let price = 20;
const bookings: number[] = [];
const reserve = tool({
  id: 'reserve',
  description: 'Reserve seats',
  enabled: (context: { allowed: boolean }) => context.allowed,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.number(),
  preview: ({ guests }) => ({ summary: 'Reserve seats?', revision: String(price), changes: { total: price * guests } }),
  execute({ guests }, { revision }) {
    assert.equal(revision, String(price));
    bookings.push(guests);
    return guests;
  },
});
const agent = createAgent({ model, tools: { reserve }, version: '1' });
const access = { context: { allowed: true }, storage: memoryStorage() };
const question = 'Reserve four seats';
await assert.rejects(agent.run(question, { ...access, tokenBudget: 1 }), { limitReason: 'token_budget' });
const newThreadId = crypto.randomUUID();
const first = await agent.run(question, { ...access, newThreadId });
assert.equal(first.status, 'pending');
assert.deepEqual(first.changes, { total: 80 });
assert.equal(first.usage.totalTokens, 14);
const saved = await agent.restore(newThreadId, access);
assert.equal(saved.status, 'pending');
assert.equal(saved.usage.requests, 0);
assert.equal(saved.actionId, first.actionId);
assert.equal(bookings.length, 0);

await assert.rejects(
  agent.run({ ...access, context: { allowed: false }, actionId: saved.actionId, action: 'approve' }),
  { reason: 'thread_conflict' },
);
assert.equal(bookings.length, 0);
price = 25;
const revised = await agent.run({ ...access, actionId: saved.actionId, action: 'approve' });
assert.equal(revised.status, 'pending');
assert.notEqual(revised.actionId, first.actionId);
assert.deepEqual(revised.changes, { total: 100 });
assert.equal(bookings.length, 0);
const declined = await agent.run({ ...access, actionId: revised.actionId, action: 'reject' });
assert.equal(declined.status, 'rejected');
assert.equal(bookings.length, 0);

const next = await agent.run(question, access);
assert.equal(next.status, 'pending');
assert.equal(bookings.length, 0);
const decision = { ...access, actionId: next.actionId, action: 'approve' as const };
assert.equal((await agent.run(decision)).status, 'executed');
assert.equal((await agent.run(decision)).status, 'executed');
assert.deepEqual(bookings, [4]);
console.log('One booking for four');
