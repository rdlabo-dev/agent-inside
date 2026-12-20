import { expect, it } from 'vitest';
import { planCompaction, fitMemory, memoryReserveBytes, measureHandoff } from './compaction.js';
import { Observation } from '../conversation/observation.js';
import { decisions } from '../loop/decisions.js';
import { prepareConversation } from './conversation.js';

const batch = { through: '2', ids: ['1', '2'], turns: ['old', 'new'] };

it('restores an oversized batch without repeating visible turns', () => {
  expect(fitMemory({ batch }, new Set(['1']), 32)).toEqual({ pending: [{ id: '2', text: 'new' }] });
});

it('keeps the checkpoint and signals a gap when no whole turn fits', () => {
  const checkpoint = { through: '0', summary: 'earlier' };
  expect(fitMemory({ batch, checkpoint }, new Set(), 0)).toEqual({ checkpoint, incomplete: true });
});

it('omits empty memory when all pending turns are visible', () => {
  expect(fitMemory({ pending: [{ id: '1', text: 'old' }] }, new Set(['1']), 0)).toBeUndefined();
});

it('budgets for the checkpoint, escaped text and gap marker in a JSON request', () => {
  const request = { messages: ['Question'] };
  const checkpoint = { through: '0', summary: 'Summary' };
  const pending = [{ text: 'Old €'.repeat(100) }, { text: 'Latest "answer"' }];
  const memory = { checkpoint, pending };
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
  const limit = bytes(request) + memoryReserveBytes(memory) + bytes(pending[1]) + 1;
  const fitted = fitMemory(memory, new Set(), limit - bytes(request) - memoryReserveBytes(memory));
  expect(fitted).toEqual({ checkpoint, pending: pending.slice(1), incomplete: true });
  expect(bytes({ ...request, memory: fitted })).toBeLessThanOrEqual(limit);
  expect(memoryReserveBytes(undefined)).toBe(0);
});

it('starts at six older turns and batches at most eight', () => {
  const turns = Array.from({ length: 12 }, (_, i) => ({ id: String(i), text: 'x' }));
  expect(planCompaction(turns.slice(0, 8)).batch).toBeUndefined();
  expect(planCompaction(turns.slice(0, 9)).batch?.turns).toHaveLength(6);
  expect(planCompaction(turns).pending).toEqual(turns.slice(8));
});

it('counts escaped UTF-8 bytes only outside the three recent turns', () => {
  const recent = Array.from({ length: 3 }, (_, i) => ({ id: String(i), text: 'z'.repeat(5000) }));
  const plan = (n: number) => planCompaction([{ id: 'old', text: '€\n' + 'x'.repeat(n) }, ...recent]);
  expect(plan(4087).batch).toBeUndefined();
  expect(plan(4088).batch?.through).toBe('old');
});

it('retains the original user correction when only a later fragment is selected', async () => {
  const messages = ['Italy only', '🍷'.repeat(3500), 'q', 'a', 'q', 'a', 'q', 'a'];
  const { memory } = prepareConversation({ history: { messages }, recent: messages.slice(-6) });
  let part = 0;
  const driver = decisions(
    'continue',
    {
      decide: async () => ({
        tokens: 1,
        answers: {
          review: { type: 'choice', choice: 'accept' },
          retain_0: { type: 'choice', choice: ++part === 1 ? 'skip' : 'keep' },
        },
      }),
    },
    new Observation(),
  );
  const checkpoint = await driver.checkpoint(memory, undefined, async () => 'Wine selection');
  expect(checkpoint?.constraints).toEqual(['Italy only']);
});

it('sizes a short handoff against the actual escaped history before generation', async () => {
  const previous = { through: '1', summary: 'Earlier "question"', constraints: ['Keep ¥ prices'] };
  const memory = {
    checkpoint: previous,
    batch: {
      through: '3',
      ids: ['3'],
      turns: [JSON.stringify({ user: '4名の見積りは？', assistant: '合計19,500円です。' })],
    },
    pending: [{ text: 'not part of this batch'.repeat(30) }],
  };
  const { beforeBytes, afterBytes } = measureHandoff(memory, { ...previous, through: '3', summary: '' });
  const available = beforeBytes - afterBytes - 1;
  const driver = decisions(
    'next',
    {
      decide: async () => ({ answers: { review: { type: 'choice', choice: 'accept' } }, tokens: 1 }),
    },
    new Observation(),
  );
  const result = await driver.checkpoint(memory, undefined, async system => {
    expect(system).toContain(available + ' UTF-8 bytes');
    return '4名見積り19,500円';
  });
  expect(result).toEqual({ ...previous, through: '3', summary: '4名見積り19,500円' });
  // Even a reviewed draft at byte parity must fall back to raw history.
  const expanded = await driver.checkpoint(memory, undefined, async () => 'x'.repeat(available + 1));
  expect(expanded).toEqual(previous);
});

it('keeps the transcript without buying a handoff when even its envelope cannot shrink', async () => {
  const driver = decisions('next', { decide: async () => undefined }, new Observation());
  const memory = { batch: { through: '1', ids: ['1'], turns: ['x'] } };
  const result = await driver.checkpoint(memory, undefined, async () => {
    throw Error('impossible to shrink');
  });
  expect(result).toBeUndefined();
});
