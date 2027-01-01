import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AgentError, createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import { packingNote } from './packing.ts';
import { packingRequest, packingText } from './rules.ts';
import rows from './examples.json' with { type: 'json' };

const main = process.argv[2] === 'main';
const packingAnswer = main ? undefined : (await import('./answer.ts')).packingAnswer;
const results = [];
const modelText = 'scripted response';

async function check(row, route, condition = 'ordinary') {
  const [[sku, bottles, confirmed]] = row.items;
  const stockValue = { bottles, confirmed };
  const thread = randomUUID();
  const storage = memoryStorage();
  let calls = 0,
    reads = 0,
    allowed = condition !== 'denied',
    requestedSku = null,
    received = null,
    kind,
    answer = null;
  const stock = tool({
    description: 'Look up stock in bottles by SKU.',
    enabled: () => allowed,
    inputSchema: z.object({ sku: z.string() }),
    outputSchema: z.object({ bottles: z.int().nullable(), confirmed: z.boolean() }),
    execute(input) {
      assert(allowed);
      reads++;
      if (condition === 'revoked') allowed = false;
      requestedSku = input.sku;
      received = input.sku === sku ? stockValue : { bottles: null, confirmed: false };
      return received;
    },
  });
  const model = {
    async doGenerate() {
      calls++;
      const part =
        calls === 1
          ? { type: 'tool-call', toolName: 'stock', toolCallId: 't', input: JSON.stringify({ sku }) }
          : { type: 'text', text: modelText };
      return { content: [part], usage: { inputTokens: { total: 3 }, outputTokens: { total: 0 } } };
    },
  };
  if (route === 'ui') {
    const choice = packingRequest(row.question, row.size);
    if (choice) {
      try {
        const found = await stock({ sku: choice.sku });
        if (allowed) answer = packingText(found, choice.size) ?? null;
      } catch (e) {
        assert.match(e.message, /Access denied/i);
        assert(!allowed);
      }
    }
    kind = answer ? 'app' : allowed ? 'clarify' : 'denied';
    assert.equal(answer, allowed ? row.want : null);
    assert.equal(await storage.load(thread), undefined);
    assert.equal(reads, choice && condition !== 'denied' ? 1 : 0);
  } else {
    const plugin = route === 'note' ? packingNote(q => packingRequest(q, row.size)) : packingAnswer(row.size);
    const agent = createAgent({ model, tools: { stock }, plugins: [plugin] });
    if (condition === 'denied') {
      // Even when the provider proposes a hidden tool it must not run.
      try {
        const r = await agent.run(row.question, { storage, newThreadId: thread });
        answer = r.output;
        kind = 'model';
        assert.equal(answer, modelText);
        assert.equal(r.usage.requests, calls);
        assert.equal((await agent.restore(thread, { storage })).output, answer);
      } catch (e) {
        assert.match(e.message, /denied|unknown tool|unavailable|not available|unrecognized|not found/i);
        kind = 'rejected';
      }
      assert.equal(reads, 0);
    } else if (condition !== 'ordinary') {
      await assert.rejects(
        agent.run(row.question, {
          storage,
          newThreadId: thread,
          ...(condition === 'budget' ? { tokenBudget: 3 } : {}),
        }),
        e =>
          condition === 'budget'
            ? e instanceof AgentError && (e.limitReason ?? e.reason) === 'token_budget'
            : /Access denied/i.test(e.message),
      );
      assert.equal(await storage.load(thread), undefined);
      assert.equal(calls, 1);
      kind = condition;
    } else {
      const reply = await agent.run(row.question, { storage, newThreadId: thread });
      const restored = await agent.restore(thread, { storage });
      const direct = route === 'answer' && row.want != null;
      answer = reply.output;
      assert.equal(answer, direct ? row.want : modelText);
      assert.equal(answer, restored.output);
      assert.equal(restored.usage.requests, 0);
      assert.equal(calls, direct ? 1 : 2);
      assert.equal(reads, 1);
      assert.equal(reply.usage.requests, calls);
      assert.equal(reply.usage.totalTokens, calls * 3);
      const saved = await storage.load(thread);
      assert.deepEqual(
        saved.messages.map(m => m.content),
        [row.question, answer],
      );
      assert.deepEqual(saved.messages[1].tools, [{ name: 'stock', input: { sku }, output: stockValue }]);
      kind = direct ? 'plugin' : 'model';
    }
  }
  const store = await storage.load(thread);
  const savedMessages = store?.messages ?? [];
  const stored = savedMessages.flatMap(message => message.tools ?? []).length;
  if (!allowed) {
    assert(!JSON.stringify(store ?? {}).includes('端数'));
    assert.equal(stored, 0);
  }
  if (kind === 'model' || kind === 'plugin') {
    assert.deepEqual(
      savedMessages.map(message => message.content),
      [row.question, answer],
    );
  } else assert.equal(savedMessages.length, 0);
  results.push({
    id: row.id,
    route,
    condition,
    calls,
    reads,
    kind,
    requestedSku,
    bottles: received?.bottles ?? null,
    confirmed: received?.confirmed ?? null,
    messages: savedMessages.length,
    stored,
    answer,
  });
}
for (const route of main ? ['ui', 'note'] : ['ui', 'note', 'answer']) {
  for (const id of ['gift', 'wholesale', 'explicit', 'unknown', 'estimate', 'wrong-item']) {
    await check(
      rows.find(r => r.id === id),
      route,
    );
  }
  for (const condition of ['denied', 'revoked', ...(route === 'ui' ? [] : ['budget'])]) {
    await check(rows[0], route, condition);
  }
}
console.log(JSON.stringify(results));
