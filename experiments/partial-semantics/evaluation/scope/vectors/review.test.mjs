import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { controlledRows, expand, report } from './review.mjs';

const log = readFileSync(new URL('challenge.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);

test('all saved replies rescore and identical prompts cannot produce a paired advantage', () => {
  const results = report(log);
  assert.equal(results.physical.n, 143);
  for (const block of ['pilot', 'repeat', 'ids', 'challenge']) {
    const { all, V3, V4, leaveOut } = results[block];
    const count = block === 'challenge' ? 16 : 18;
    assert.equal(Object.keys(all).length, block === 'challenge' ? 7 : 4);
    assert.equal(leaveOut.length, block === 'challenge' ? 14 : 6);
    assert.equal(leaveOut.flatMap(r => r.omitted).length, count);
    for (const [method, row] of Object.entries(all)) {
      assert.equal(row.n, count);
      assert.equal(row.exact, V3[method].exact + V4[method].exact);
      assert.equal(row.lost, V3[method].lost + V4[method].lost);
      if (method === 'directLinks') continue;
      const { wins, losses, bothRight, bothWrong, sameWins, sameLosses } = row.pair;
      assert.equal(wins + losses + bothRight + bothWrong, count);
      assert.equal(wins + bothRight, all.directLinks.exact);
      assert.equal(losses + bothRight, row.exact);
      if (block !== 'pilot') assert.equal(sameWins + sameLosses, 0);
    }
  }
});

test('a dropped failure, duplicate trial, reassigned prompt or edited verdict invalidates the report', () => {
  const failure = log.findIndex(row => !row.exact);
  assert.ok(failure >= 0);
  assert.throws(() => expand(log.toSpliced(failure, 1)), /Incomplete/);
  assert.throws(() => expand([...log, log[0]]), /duplicate/);
  assert.throws(() => expand(log.with(0, { ...log[0], cells: log[1].cells })), assert.AssertionError);
  assert.throws(() => expand(log.with(failure, { ...log[failure], exact: true })), assert.AssertionError);
});

test('the ordering supplement reuses every original ID observation without reassignment or another draw', () => {
  const supplement = readFileSync(new URL('controls.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  const rows = controlledRows(log, supplement);
  const original = expand(log).filter(r => r.block === 'ids');
  assert.equal(supplement.length, 34);
  assert.equal(rows.length, 126);
  assert.equal(new Set(rows.map(r => r.key)).size, 78);
  assert.equal(rows.filter(r => supplement.some(call => call.key === r.key)).length, 37);
  const key = r => [r.suite, r.panel, r.id, r.method].join('/');
  const included = new Map(rows.map(r => [key(r), r]));
  assert.equal(included.size, rows.length);
  for (const row of original) assert.deepEqual(included.get(key(row)), row);
  for (const group of Map.groupBy(rows, r => [r.suite, r.panel, r.id].join('/')).values()) {
    assert.equal(group.length, 7);
  }
});
