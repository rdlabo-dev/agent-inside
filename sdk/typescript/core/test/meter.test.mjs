import { ToolKind, createAgent } from '@agent-inside/core';
import { sdkOptions } from '../../../../test/model-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { tool } from '@agent-inside/core';
import { z } from 'zod';
import { actionSdk, lockedStore } from './action-fixture.mjs';
import { observeRun } from '../dist/agent/run-context.js';
import { Observation } from '../dist/conversation/observation.js';
import { usageLedger } from '../dist/usage/accounting.js';

test('usage records distinguish unknown from zero and survive repeated snapshots', () => {
  const ledger = usageLedger(new Observation());
  ledger.add({ stage: 'generate', model: 'm', tokens: 0, usageStatus: 'unknown' }, 'failed');
  ledger.add({ stage: 'generate', model: 'm', tokens: 1, inputTokens: 1, outputTokens: 0, cost: 1e-8 });
  ledger.add({ stage: 'review', tokens: 0, cost: 0 });
  const { cost } = ledger.total();
  const entries = ledger.observation.meter.snapshot();
  assert.equal(cost, null);
  assert.deepEqual(
    entries.map(entry => entry.quantity),
    [null, 1, 0],
  );
  assert.equal(entries[0].cost, undefined);
  assert.deepEqual(entries[1].cost, { amount: '0.00000001', currency: 'USD' });
  assert.equal(entries[2].cost.amount, '0');
  assert.throws(() => (entries[1].cost.amount = '0'));
  assert.deepEqual(entries, ledger.observation.meter.snapshot());
});

test('resume meters its own run and never reuses a charge ID', async () => {
  const reserve = tool({
    kind: ToolKind.Action,
    description: 'Reserve',
    inputSchema: z.object({ sku: z.string() }),
    preview: () => ({ summary: 'Reserve', revision: 'v1', changes: {} }),
    execute: () => ({ secret: true }),
  });
  const thread = createAgent({
    ...sdkOptions(actionSdk([])),
    tools: { reserve },
    storage: lockedStore(),
    version: 'v1',
  }).thread();
  const first = await thread.run('Reserve', {
    onEvent() {
      throw Error('offline');
    },
  });
  const decision = { interruptId: first.interrupt.interruptId, approved: true };
  const next = await thread.resume(decision);
  assert.equal(next.finishReason, 'completed');
  const entries = [...first.usage.entries, ...next.usage.entries];
  assert.ok(entries.some(e => e.metric === 'tool.dispatch' && e.source === 'reserve'));
  assert.equal(new Set(entries.map(e => e.id)).size, entries.length);
  for (const run of [first, next]) assert.ok(run.usage.entries.every(e => e.runId === run.runId));
  assert.equal(
    entries.filter(e => e.unit === 'token').reduce((sum, e) => sum + e.quantity, 0),
    first.usage.totalTokens + next.usage.totalTokens,
  );
  assert.doesNotMatch(JSON.stringify(entries), /secret|sku/);
  assert.deepEqual((await thread.resume(decision)).usage.entries, []);
});

test('reported decimals and snapshots do not drift as work continues', () => {
  const ledger = usageLedger(new Observation());
  ledger.add({ stage: 'generate', model: 'm', tokens: 2, inputTokens: 1, outputTokens: 1, cost: 3e-7 });
  const before = ledger.total();
  const entries = ledger.observation.meter.snapshot();
  ledger.add({ stage: 'review', tokens: 2, cost: 0.1 });
  assert.equal(entries[0].cost.amount, '0.0000003');
  assert.equal(before.calls.length, 1);
  assert.equal(before.totalTokens, 2);
  assert.equal(ledger.total().cost, 0.1000003);
});

test('failed calls keep partial token counts as a lower bound', () => {
  const ledger = usageLedger(new Observation());
  ledger.add({ stage: 'generate', tokens: 3, inputTokens: 3, usageStatus: 'unknown' }, 'failed');
  const entries = ledger.observation.meter.snapshot();
  assert.equal(entries[0].status, 'unknown');
  assert.equal(entries[0].quantity, 3);
  assert.equal(ledger.total().totalTokens, 3);
  ledger.add({ stage: 'review', tokens: 0, inputTokens: 0, usageStatus: 'unknown' }, 'failed');
  assert.equal(ledger.observation.meter.snapshot()[1].quantity, 0);
});

test('non-scalar provider metadata cannot reach observers or the ledger', () => {
  const events = [];
  const ledger = usageLedger(new Observation(event => events.push(event)));
  const privateData = { secret: 'private-value' };
  ledger.add({
    stage: 'generate',
    tokens: 3,
    model: privateData,
    usageStatus: privateData,
    inputTokens: privateData,
    outputTokens: privateData,
    cachedInputTokens: privateData,
  });
  const { entry } = events.find(event => event.type === 'usage.recorded');
  assert.equal(entry.source, 'model');
  assert.equal(entry.status, 'unknown');
  assert.doesNotMatch(JSON.stringify([events, ledger.total(), ledger.observation.trace()]), /private-value/);
});

test('an exception before a result keeps charges and incomplete totals on the completion event', async () => {
  const events = [];
  await assert.rejects(
    observeRun(
      event => events.push(event),
      undefined,
      async observation => {
        const ledger = usageLedger(observation, 100);
        ledger.add({ stage: 'generate', tokens: 3 });
        ledger.add({ stage: 'review', tokens: 0, usageStatus: 'unknown' }, 'failed');
        assert.equal(ledger.canStart(), false);
        throw new Error('interrupted');
      },
    ),
    /interrupted/,
  );
  const end = events.at(-1);
  assert.equal(end.type, 'run.completed');
  assert.equal(end.totalTokens, null);
  assert.deepEqual(
    events.filter(e => e.type === 'usage.recorded').map(e => [e.entry.runId, e.entry.quantity]),
    [
      [end.runId, 3],
      [end.runId, null],
    ],
  );
});
