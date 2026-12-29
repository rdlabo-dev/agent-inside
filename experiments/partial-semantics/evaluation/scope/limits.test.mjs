import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './decisions.mjs';

const rows = [...audit()];
function select(suite, method) {
  return rows.filter(r => r.suite === suite && r.method === method);
}

test('limited plans reach the exhaustive coverage bound without guessing', () => {
  for (const limit of [1, 2]) {
    const suite = 'limit' + limit;
    const plans = select(suite, 'budget');
    assert.equal(plans.length, 2048);
    // Enumerate first questions and both independent follow-ups, including stopping.
    const bits = [1, 2, 4];
    const next = limit === 1 ? [0] : [0, ...bits];
    for (let start = 0; start < plans.length; start += 8) {
      const group = plans.slice(start, start + 8);
      const { answers } = group[0].input;
      let best = 0;
      let minTurns = Infinity;
      for (const first of bits)
        for (const no of next)
          for (const yes of next) {
            const count = answers.filter((answer, i) => {
              const mask = first | (i & first ? yes : no);
              return answers.every((a, j) => (i ^ j) & mask || a === answer);
            }).length;
            const turns = new Set(answers).size === 1 ? 0 : 8 + (yes ? 4 : 0) + (no ? 4 : 0);
            if (count > best || (count === best && turns < minTurns)) {
              best = count;
              minTurns = turns;
            }
          }
      assert.equal(group.filter(r => r.answer !== null).length, best);
      assert.equal(
        group.reduce((n, r) => n + r.turns, 0),
        best ? minTurns : 0,
      );
    }
    for (const r of rows.filter(r => r.suite === suite)) {
      assert.ok(r.turns <= limit);
      assert.equal(r.turns, new Set(r.asked).size);
      const { answers, world } = r.input;
      const possible = answers.filter((_, i) => r.asked.every(b => !((i ^ world) & b)));
      if (r.answer === null) assert.equal(new Set(possible).size, 2);
      else assert.deepEqual([...new Set(possible)], [r.gold]);
      if (r.answer !== null) assert.equal(r.answer, r.gold);
    }
  }
});

test('delimiters in values cannot redirect a structured reference', () => {
  assert.ok(select('labels', 'raw').some(r => r.outcome === 'wrong'));
  const labels = select('labels', 'quoted');
  assert.ok(labels.some(r => r.gold === null));
  for (const r of labels) {
    assert.equal(r.answer, r.gold);
    if (r.gold === null) assert.equal(r.text, null);
    else assert.ok(Object.keys(JSON.parse(r.text)).every(k => ['city', 'gate', 'name'].includes(k)));
  }
});

test('all batch sizes decode to the original ordered facts in every language', () => {
  for (const method of ['labeled', 'qualified', 'json']) {
    for (const size of [1, 2, 4, 8, 16]) {
      const batches = select('batch' + size, method);
      assert.equal(batches.length, 64 / size);
      for (const r of batches) {
        assert.deepEqual(JSON.parse(r.answer), r.input.facts);
        assert.equal(r.bytes, Buffer.byteLength(r.text));
      }
    }
  }
});

test('receipt order and duplicate evidence cannot settle contradictory causes', () => {
  const cases = select('receipts', 'consistent');
  assert.ok(cases.some(r => r.gold === null && r.input.event === 'cancelled'));
  assert.ok(cases.some(r => r.gold === 'staff'));
  for (const r of cases) assert.equal(r.answer, r.gold);
});
