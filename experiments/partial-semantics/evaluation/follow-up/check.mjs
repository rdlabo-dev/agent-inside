// Recheck the redacted, synthetic follow-up from the frozen parser build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { createParser } from '../../index.mjs';

function load(path) {
  return readFileSync(new URL(path, import.meta.url), 'utf8').trim();
}

function csv(path) {
  const [header, ...items] = load(path).split('\n');
  const fields = header.split(',');
  return items.map(line => {
    const row = line.split(',');
    assert.equal(row.length, fields.length);
    return Object.fromEntries(fields.map((k, i) => [k, row[i]]));
  });
}

const parser = createParser(readFileSync(new URL('../../dist/partial.wasm', import.meta.url)));
const pairs = load('pairs.jsonl').split('\n').map(JSON.parse);
assert.equal(new Set(pairs.map(p => p.id)).size, 80);
let sameRead = 0,
  collision = 0,
  absent = 0,
  affected = 0;
const decisions = [];
for (const p of pairs) {
  const [x, y] = p.questions;
  const [a, b] = p.expected;
  assert.notEqual(a, b);
  for (const [expected, decision] of [
    [a, p.a],
    [b, p.b],
  ]) {
    assert.equal(decision.exact ?? '?', expected);
    for (const [name, actual] of Object.entries(decision)) {
      if (name !== 'rank' && actual !== null) assert.equal(actual, expected);
    }
    decisions.push(decision);
  }
  if (!p.cues) {
    assert.equal(x, y);
    continue;
  }
  sameRead++;
  const [first, second] = p.cues;
  assert(x.includes(first) && !x.includes(second));
  assert(y.includes(second) && !y.includes(first));
  const left = parser.text(x),
    right = parser.text(y);
  if (!left && !right) absent++;
  if (left && same(left, right)) {
    collision++;
    affected += [p.a, p.b].filter(r => r.edge != null).length;
  }
}
assert.deepEqual([sameRead, collision, absent, affected], [60, 22, 22, 11]);
for (const [key, n, agree] of [
  ['exact', 160, 140],
  ['edge', 156, 37],
  ['edgeInvert', 156, 1],
  ['edgeScope', 156, 0],
  ['connector', 160, 9],
  ['any', 160, 0],
  ['hiddenColumn', 57, 0],
]) {
  const xs = decisions.filter(d => Object.hasOwn(d, key));
  assert.deepEqual([xs.length, xs.filter(r => r[key] !== null).length], [n, agree], key);
}
const ranks = decisions.filter(d => d.rank);
assert.equal(ranks.length, 44);
for (const [key, n] of Object.entries({ connector: 9, edge: 5, order: 0, tie: 2, limit: 0, all: 0 })) {
  assert.equal(ranks.filter(r => r.rank[key] !== null).length, n, key);
}

const { raw, args, value, utterances } = JSON.parse(load('print.json'));
const tool = parser.register(raw);
const output = parser.observe(tool.outputSchema, value);
assert(output && parser.observe(tool.inputSchema, args) && value.end_stamp);
assert.deepEqual(utterances, pairs.find(p => p.id === 'hR042').questions);
assert(parser.text(utterances[0]));
assert.deepEqual(...utterances.map(q => parser.text(q)));
for (const q of utterances) assert.equal(parser.match(q, output), undefined);
for (const inclusive of [false, true]) {
  const selected = value.press_runs.filter(r => r.two_sided && (inclusive ? r.rejects <= 8 : r.rejects < 8));
  assert.deepEqual(
    ['impressions', 'sheets'].map(k => selected.reduce((n, r) => n + r[k], 0)),
    [2790, 1395],
  );
}

const dialog = csv('dialog.csv');
assert.equal(new Set(dialog.map(r => [r.run, r.id, r.rep].join('/'))).size, 540);
const oracle = load('../oracle/paired.jsonl').split('\n').map(JSON.parse);
for (const trial of dialog.filter(x => x.run !== 'dev')) {
  const entry = oracle.find(x => x.set === trial.run && x.id === trial.id);
  const [ok, calls, input, output] = entry.arms.Base[Number(trial.rep) - 1];
  assert.deepEqual([ok, calls, input + output], [trial.passed, trial.calls, trial.tokens].map(Number));
}
const missing = dialog.filter(r => r.run === 'luna' && r.source === 'missing');
assert.equal(missing.length, 30);
assert(
  missing.every(
    r => r.passed === '0' && +r.reads > 0 && r.savedMode === 'C4' && r.savedPassed === '1' && r.savedAsked === '1',
  ),
);
assert.equal(
  missing.reduce((n, r) => n + Number(r.reads), 0),
  33,
);
assert.equal(missing.filter(r => r.asked === '1').length, 14);
assert.equal(missing.filter(r => ['date', 'inDescription'].includes(r.firstDate)).length, 17);
assert(
  dialog
    .filter(r => r.run === 'luna' && r.source !== 'missing')
    .every(r => r.passed === r.savedPassed && r.savedAsked === '0'),
);
const replay = csv('replay.csv');
assert.equal(replay.length, 42);
for (const r of replay) {
  const base = replay.find(x => x.runName === r.runName && x.arm === 'Base');
  assert.equal(+r.tokens, +r.input + +r.output);
  assert.equal(+r.ok, +base.ok + +r.gained - +r.lost);
  assert.equal(+r.n, 240);
  assert(Math.abs(100 * (1 - r.tokens / base.tokens) - r.tokenSavingPct) < 0.001);
}
console.log('Verified 80 pairs, the print counterexample, 540 recorded dialogue attempts and 42 replay totals.');
