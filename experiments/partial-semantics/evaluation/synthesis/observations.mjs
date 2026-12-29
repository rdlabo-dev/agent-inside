// Keep per-trial counts. No actual tool arguments, model responses or receipts leave this process.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { finalists } from './meters.mjs';
import { readTrials } from './sensitivity.mjs';
import { make } from './holdout/build.mjs';
import { score } from './holdout/grade.mjs';

const { cases, gold } = make();
const tasks = new Map(cases.map(t => [t.uid, t]));
function id(uid, rep, arm) {
  return [uid, rep, arm].join('/');
}
const trials = new Map(readTrials(process.argv[2]).map(t => [id(t.uid, t.rep, t.arm), t]));
const fields = [
  'removed',
  'added',
  'declared',
  'filled',
  'conflicts',
  'listing',
  'aggregate',
  'unsupported',
  'displayed',
  'before',
  'after',
  'direct',
];

console.log(
  [
    'uid',
    'rep',
    'arm',
    ...fields,
    'firstInput',
    'firstOutput',
    'firstDefinitions',
    'firstServiceMs',
    'proposals',
    'receipts',
    'laterInput',
    'laterOutput',
    'fault',
    'expectedReads',
    'possibleArgs',
    'correctArgs',
    'repeatedProposal',
    'unsupportedAnswer',
  ].join(','),
);
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const run = JSON.parse(line);
  const { uid, rep, mode, meter, requests, timing, receipts, proposals } = run;
  const grade = score(tasks.get(uid), gold[uid], run);
  const key = id(uid, rep, mode);
  const row = trials.get(key);
  assert(row && (mode === 'B0' || finalists.includes(mode)));
  trials.delete(key);
  assert.equal(Number(grade.ok), row.ok);
  assert.equal(Number(grade.passed), row.evidence);
  assert.equal(Number(grade.answered), row.answered);
  const values = fields.map(k => meter[k] ?? 0);
  assert(values.every(v => Number.isSafeInteger(v) && v >= 0));
  assert.equal(meter.direct, row.local);
  assert.equal(Number(meter.removed > 0), row.omit);
  assert.equal(meter.displayed, row.labels + row.refs + row.packing);
  if (mode === 'B0') assert(values.every(v => v === 0));
  if (row.local) assert.equal(requests.length, 1);
  if (row.ok) assert.equal(receipts.length, row.reads);
  const first = requests[0];
  const later = requests.slice(1);
  const sum = k => later.reduce((s, call) => s + call[k], 0);
  for (const k of ['input', 'output']) assert.equal((first?.[k] ?? 0) + sum(k), row[k]);
  console.log(
    [
      uid,
      rep,
      mode,
      ...values,
      first?.input,
      first?.output,
      timing[0]?.defs,
      timing[0]?.ms,
      proposals.length,
      receipts.length,
      sum('input'),
      sum('output'),
      grade.fault,
      grade.expectedReads,
      grade.possibleArgs,
      grade.correctArgs,
      grade.repeatedProposal,
      Number(grade.unsupported),
    ].join(','),
  );
}
assert.equal(trials.size, 0);
