import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paths, sweep, totals } from './q-counter.mjs';

const gate = '00000111';
const change = '00110101';

test('a skewed prior reverses the question ranking without changing any answer', () => {
  const fixed = paths('Q2', gate);
  const planned = paths('Q5', gate);
  assert.equal(totals(planned).questions, 14);
  assert.equal(totals(fixed).questions, 22);
  assert.equal(totals(planned, 4).questions, 62);
  assert.equal(totals(fixed, 4).questions, 54);
  assert.equal(totals(planned, 4).resolved, 24);
  assert.equal(totals(fixed, 4).resolved, 24);
  assert.equal(totals(planned, 4).avoidable, 18);
  assert.equal(totals(fixed, 4).avoidable, 0);
});

test('no user profile leaks into the first question, and a refusal ends the path', () => {
  for (const arm of ['Q2', 'Q4', 'Q5']) {
    const ordinary = paths(arm, change);
    const refusals = paths(arm, change, 'refuseAll');
    assert.equal(new Set(ordinary.map(r => r.asked[0])).size, 1);
    for (const r of refusals) {
      const original = ordinary[r.i].asked;
      const pos = original.indexOf('student');
      assert.deepEqual(r.asked, pos < 0 ? original : original.slice(0, pos + 1));
      assert.equal(r.resolved, pos < 0);
    }
    assert.equal(totals(refusals).disclosed, 0);
    assert.equal(totals(refusals).resolved, arm === 'Q5' ? 0 : 4);
  }
});

test('equal missingness and refusal rates can hide unequal outcomes', () => {
  const a = paths('Q5', change, 'giveEqual');
  const b = paths('Q5', change, 'giveDifferent');
  assert.equal(a.filter(r => r.volunteer).length, 4);
  assert.equal(b.filter(r => r.volunteer).length, 4);
  assert.equal(totals(a).avoidable, 0);
  assert.equal(totals(b).avoidable, 4);
  const coverage = ['refuseStudents', 'refuseEqual', 'refuseDifferent'].map(setting => {
    const rows = paths('Q2', change, setting);
    assert.equal(rows.filter(r => r.refuse).length, 4);
    return totals(rows).resolved;
  });
  assert.deepEqual(coverage, [6, 8, 4]);
});

test('the exhaustive sweep retains ties and adverse directions', () => {
  const result = sweep();
  for (const [key, counts] of Object.entries(result)) {
    assert.equal(counts.improves + counts.ties + counts.regresses, key.startsWith('skew') ? 2048 : 256);
  }
  assert.equal(result.uniformQuestions.regresses, 0);
  assert.equal(result.skewQuestions.regresses, 32);
  assert.equal(result.uniformAvoidable.regresses, 32);
  assert.equal(result.refusalHolds.regresses, 32);
});
