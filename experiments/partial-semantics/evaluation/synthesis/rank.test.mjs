import assert from 'node:assert/strict';
import test from 'node:test';
import { rank } from './rank.mjs';

function row(arm, values = {}) {
  return {
    arm,
    n: 100,
    success: 90,
    tokens: 900,
    p50: 10,
    p95: 40,
    risk: 2,
    disqualified: false,
    signature: 'trajectory-' + arm,
    ...values,
  };
}

test('exclude B0 equivalents, probes and disqualified arms before choosing the simplest representative', () => {
  const rows = [
    row('P', { signature: 'trajectory-B0' }),
    row('F'),
    row('R'),
    row('P-H', { disqualified: true }),
    row('B0'),
    row('P-MN', { signature: 'common', tokens: 1 }),
    row('B5L-N', { signature: 'common' }),
    row('P-M', { signature: 'common' }),
    row('H', { signature: 'common', disqualified: true }),
  ];
  const before = structuredClone(rows);
  const ranked = rank(rows);
  assert.deepEqual(
    ranked.map(x => [x.arm, x.interventions]),
    [['B5L-N', 2]],
  );
  assert.deepEqual(rows, before);
  assert.deepEqual(rank(rows.toReversed()), ranked);
});

test('prefer risk, then the inclusive B0 margin, then global Pareto front', () => {
  const result = rank([
    row('B0'),
    row('H', { success: 97, tokens: 97, p50: 1, risk: 3 }),
    row('B5L', { success: 88, tokens: 176, p50: 2, risk: 0 }),
    row('M', { success: 89, tokens: 267, p50: 3 }),
    row('N', { success: 89, tokens: 356, p50: 4, risk: 1 }),
  ]);
  assert.deepEqual(
    result.map(x => [x.arm, x.rank, x.front, x.eligibleRisk, x.withinMargin]),
    [
      ['M', 1, 2, true, true],
      ['N', 2, 3, true, true],
      ['B5L', 3, 2, true, false],
      ['H', 4, 1, false, true],
    ],
  );
});

test('one percentage point is five trials out of 516 and two out of 288', () => {
  for (const [n, allowed] of [
    [516, 5],
    [288, 2],
  ]) {
    const result = rank([
      row('B0', { n, success: n }),
      row('H', { n, success: n - allowed }),
      row('M', { n, success: n - allowed - 1, tokens: 10 }),
    ]);
    assert.deepEqual(
      result.map(x => [x.arm, x.withinMargin]),
      [
        ['H', true],
        ['M', false],
      ],
    );
  }
});

test('recompute the one-point window after every choice instead of chaining adjacent ties', () => {
  const result = rank([
    row('B0'),
    row('H', { success: 95, tokens: 285 }),
    row('M', { success: 94, tokens: 188 }),
    row('N', { success: 93, tokens: 93 }),
  ]);
  assert.deepEqual(
    result.map(x => [x.arm, x.front, x.tokensPerSuccess]),
    [
      ['M', 1, 2],
      ['H', 1, 3],
      ['N', 1, 1],
    ],
  );
});

test('Pareto cost includes all tokens per success, while p95 only breaks ties', () => {
  const result = rank([
    row('B0'),
    row('H', { p95: 30 }),
    row('N', { p95: 20 }),
    row('M', { success: 89, tokens: 899, p95: 10 }),
  ]);
  assert.deepEqual(
    result.map(x => [x.arm, x.front]),
    [
      ['N', 1],
      ['H', 1],
      ['M', 2],
    ],
  );
});

test('equal cost uses median, p95, intervention count and lexical name, in that order', () => {
  const result = rank([
    row('B0'),
    row('M'),
    row('H'),
    row('P-H'),
    row('N', { p95: 35 }),
    row('P-MN', { success: 89, tokens: 890, p50: 9, p95: 80 }),
  ]);
  assert.deepEqual(
    result.map(x => x.arm),
    ['P-MN', 'N', 'H', 'M', 'P-H'],
  );
});

test('zero successes cannot earn a finite cost advantage, even with zero tokens', () => {
  const result = rank([
    row('B0', { success: 0 }),
    row('M', { success: 0, tokens: 0 }),
    row('H', { success: 1, tokens: 1000 }),
  ]);
  assert.deepEqual(
    result.map(x => [x.arm, x.front, x.tokensPerSuccess]),
    [
      ['H', 1, 1000],
      ['M', 2, null],
    ],
  );
});

test('invalid, mixed or unregistered populations cannot enter the ordering', () => {
  assert.throws(() => rank([row('H')]), /B0/);
  assert.throws(() => rank([row('B0'), row('B0')]), /Duplicate/);
  assert.throws(() => rank([row('B0'), row('H', { n: 200 })]), /same fixed trials/);
  assert.throws(() => rank([row('B0'), row('B6')]), /Unknown candidate/);
  assert.deepEqual(rank([row('B0')]), []);
});
