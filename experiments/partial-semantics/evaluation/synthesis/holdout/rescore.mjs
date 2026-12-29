// Score a complete four-arm experiment from the runner's task-level records.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { make } from './build.mjs';
import { score } from './grade.mjs';

const { cases, gold } = make();
const tasks = new Map(cases.map(t => [t.uid, t]));
const arms = new Set();
const seen = new Set();
const rows = [];
for (const line of readFileSync(0, 'utf8').trim().split('\n')) {
  const run = JSON.parse(line);
  const { uid, rep, mode } = run;
  assert(tasks.has(uid), 'Unknown question');
  assert([1, 2, 3].includes(rep), 'Invalid repetition');
  assert(typeof mode === 'string' && mode.trim(), 'Missing arm');
  arms.add(mode);
  const trial = JSON.stringify([uid, rep, mode]);
  assert(!seen.has(trial), 'Duplicate trial');
  seen.add(trial);
  rows.push({ uid, rep, mode, ...score(tasks.get(uid), gold[uid], run) });
}
assert(arms.size === 4 && arms.has('B0'), 'Expected B0 and three candidates');
assert.equal(rows.length, tasks.size * 3 * arms.size, 'Incomplete panel');
for (const row of rows) console.log(JSON.stringify(row));
