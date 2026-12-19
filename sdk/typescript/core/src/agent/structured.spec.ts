import { it, expect } from 'vitest';
import { planCompaction, resumeMemory } from '../context/compaction.js';
it('never advances a missing boundary and only folds complete turns before the tail', () => {
  const turns = Array.from({ length: 12 }, (_, i) => ({ id: String(i), text: 'turn ' + i }));
  const checkpoint = { through: '2', summary: 'updated' };
  const plan = planCompaction(turns, checkpoint);
  expect(plan.batch).toEqual({
    through: '8',
    ids: turns.slice(3, 9).map(t => t.id),
    turns: turns.slice(3, 9).map(t => t.text),
  });
  expect(plan.pending).toEqual(turns.slice(9));
  expect(planCompaction(turns.slice(3), checkpoint)).toEqual({ pending: turns.slice(-3), incomplete: true });
  const retry = resumeMemory(plan);
  expect(retry.batch).toBeUndefined();
  expect(retry.pending).toEqual(turns.slice(3));
  expect(retry.checkpoint).toEqual(checkpoint);
  expect(retry.pending?.map(row => row.text)).toEqual(turns.slice(3).map(row => row.text));
  expect(resumeMemory(retry)).toEqual(retry);
  const accepted = resumeMemory(plan, { through: '8', summary: 'accepted' });
  expect(accepted.pending).toEqual(turns.slice(9));
});
