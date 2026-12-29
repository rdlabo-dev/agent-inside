// Replay observed original G1 responses only for paths that would fall back.
import assert from 'node:assert/strict';
import { decide } from '../scope/probe.mjs';
import { design } from './analyze-g1.mjs';
import { read } from './relay.mjs';
import { intervals } from './stats.mjs';

// Change one quantifier or lose one conjunct. Gold stays with the scorer.
export function interpret(task, states) {
  if (task !== 'binding') {
    const other = task === 'some' ? 'all' : 'some';
    return { clean: decide(task, states), wrong: decide(other, states) };
  }
  const [a, b] = states;
  const first = { 0: 'F', 1: 'T', '?': 'U' }[a];
  const second = { 0: 'T', 1: 'F', '?': 'U' }[b];
  const clean = [first, second].includes('F') ? 'F' : first === second ? first : 'U';
  return { clean, wrong: first };
}

export function roomPairs(responses) {
  assert.equal(new Set(responses.map(r => r.id)).size, responses.length);
  return responses.map(row => {
    const { task, states, arm, gold } = design.get(row.id);
    const hard = Number(['binding', 'none', 'one'].includes(task)) * 2 + Number(arm.includes('alias'));
    return { ...row, caseId: row.id, structure: task, gold, hard, base: row.answer.trim(), ...interpret(task, states) };
  });
}

// Exact expectation under uniform random assignment or concentration on the
// highest difficulty tiers first. Ties share the remaining probability mass.
export function probabilities(rows, precision, recall, concentrated) {
  assert.ok(0 <= recall && recall <= precision && precision <= 1 && precision > 0);
  const coverage = recall / precision;
  let errors = rows.length * (1 - precision);
  const assigned = new Map();
  const tiers = Map.groupBy(rows, r => (concentrated ? r.hard : 0));
  for (const [level, group] of [...tiers].sort(([a], [b]) => b - a)) {
    const count = Math.min(group.length, errors);
    errors -= count;
    assigned.set(level, count / group.length);
  }
  return rows.map(r => {
    const wrong = coverage * assigned.get(concentrated ? r.hard : 0);
    return { clean: coverage - wrong, wrong, fallback: 1 - coverage };
  });
}

export const settings = [
  [1, 1],
  [0.99, 0.99],
  [0.95, 0.95],
  [0.9, 0.9],
  [0.8, 0.8],
  [0.99, 0.4],
  [0.99, 0.2],
];

export function project(rows, precision, recall, hard, abstain) {
  const weights = probabilities(rows, precision, recall, hard);
  const output = {
    precision,
    recall,
    assignment: hard ? 'hard' : 'random',
    onError: abstain ? 'undefined' : 'corrupt',
    n: rows.length,
    base: 0,
    success: 0,
    gains: 0,
    losses: 0,
    newOverclaims: 0,
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  const pairs = rows.map((r, i) => {
    const weight = weights[i];
    const wrong = abstain ? 0 : weight.wrong;
    const fallback = weight.fallback + (abstain ? weight.wrong : 0);
    const base = Number(r.base === r.gold);
    const success = weight.clean * (r.clean === r.gold) + wrong * (r.wrong === r.gold) + fallback * base;
    output.base += base;
    output.success += success;
    output.gains += success * (1 - base);
    output.losses += (1 - success) * base;
    if (r.gold === 'U' && !['F', 'T'].includes(r.base) && ['F', 'T'].includes(r.wrong)) {
      output.newOverclaims += wrong;
    }
    output.calls += fallback;
    output.inputTokens += fallback * r.inputTokens;
    output.outputTokens += fallback * r.outputTokens;
    return [
      { ...r, success, inputTokens: r.inputTokens * fallback, outputTokens: r.outputTokens * fallback },
      { ...r, success: base },
    ];
  });
  const { clusterPP, clusterPPLo, clusterPPHi } = intervals(pairs);
  const allWrong = rows.filter(r => r.wrong === r.gold).length;
  const uniformBreakEven =
    rows.length === allWrong ? 0 : Math.max(0, (output.base - allWrong) / (rows.length - allWrong));
  return { ...output, allWrong, uniformBreakEven, clusterPP, clusterPPLo, clusterPPHi };
}

export function csv(rows) {
  const fmt = n => (typeof n === 'number' ? Number(n.toFixed(5)) : n);
  return [Object.keys(rows[0]).join(','), ...rows.map(r => Object.values(r).map(fmt).join(','))].join('\n');
}

if (import.meta.main) {
  const rows = roomPairs(read(process.argv[2] ?? new URL('results/original.jsonl', import.meta.url)));
  assert.ok(rows.length, 'Pass an original G1 responses file');
  for (const r of rows) assert.equal(r.clean, r.gold);
  const projections = [];
  for (const [p, r] of settings)
    for (const hard of [false, true])
      for (const abstain of [false, true]) {
        projections.push(project(rows, p, r, hard, abstain));
      }
  console.log(csv(projections));
}
