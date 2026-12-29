import assert from 'node:assert/strict';
import test from 'node:test';
import { jobs, projections } from './challenge.mjs';
import { objections } from './objections.mjs';
import { projectIds } from './run.mjs';

test('records 1 and 10 stay distinct when a dependency crosses index 9', () => {
  const items = Array.from({ length: 11 }, (_, i) => ({
    features: 'field=' + i,
    needs: i === 0 ? [10] : [],
  }));
  const result = projectIds({ query: 'field=0', items });
  assert.deepEqual(result.directLinks, [0, 10]);
  assert.deepEqual(result.top2CheckedLinks, [0, 10]);
});

test('all methods share the same draw when the model cannot see a difference', () => {
  const calls = jobs();
  const all = calls.flatMap(job => job.cells);
  assert.equal(calls.length, 143);
  assert.equal(all.length, 256);
  assert.equal(new Set(calls.map(job => job.prompt)).size, calls.length);
  assert.equal(new Set(all.map(cell => JSON.stringify(cell))).size, all.length);
  for (const job of calls) {
    const { block } = job.cells[0];
    const input = JSON.parse(job.prompt.split('\n').at(-1));
    assert.deepEqual(block === 'repeat' ? input : input.map(([id]) => id), job.records);
    if (block !== 'repeat') assert.ok(input.every(pair => pair.length === 2 && pair.every(v => typeof v === 'string')));
    if (job.cells.some(c => c.panel === 'base' && c.method === 'directLinks')) {
      assert.ok(job.cells.some(c => c.method === 'top2CheckedLinks'));
    }
  }
});

test('switching metadata alone can help and hurt ranking, without changing the requested evidence', () => {
  const examples = [...objections()];
  for (const suite of ['V3', 'V4']) {
    const pair = examples.filter(e => e.suite === suite && ['short', 'long'].includes(e.id));
    assert.deepEqual(pair[0].required, pair[1].required);
    assert.equal(pair[0].question, pair[1].question);
    assert.deepEqual(
      pair[0].input.items.map(r => r.text),
      pair[1].input.items.map(r => r.text),
    );
    for (const { id, input, required } of pair) {
      const arms = projections(input, true);
      assert.equal(arms.directLinks.length, input.items.length);
      assert.deepEqual(
        arms.top2CheckedLinks.filter(i => required.includes(i)),
        id === 'short' ? required : [],
      );
    }
  }
});

test('ordering cannot drop a record and no-match handoff retains the full source', () => {
  for (const { input, required } of objections()) {
    const arms = projections(input, true);
    for (const ids of [arms.directFirst, arms.rankedFull]) {
      assert.deepEqual(
        [...ids].sort((a, b) => a - b),
        arms.full,
      );
    }
    if (!required.length) {
      for (const ids of [arms.direct, arms.directLinks, arms.top2CheckedLinks]) assert.deepEqual(ids, arms.full);
    }
  }
});
