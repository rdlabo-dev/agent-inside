// Replay the supplied calculation on the SDK's own first observations.
// All 100 service payloads are synthetic. Only a verified first call and receipt count.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { make } from '../confirmation/build.mjs';
import { translated } from '../prototype/decisions.mjs';
import { evaluatePlan } from '../prototype/executor.mjs';

function read(file) {
  return readFileSync(new URL(file, import.meta.url), 'utf8').trim();
}
function hash(x) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
const { cases, gold } = make();
const tasks = new Map(cases.map(t => [t.uid, t]));
// Exclude wrong or multiple proposals even when a required observation was also obtained.
const misses = new Map(Object.entries(JSON.parse(read('../confirmation/first-misses.json'))));
const observed = new Map();
const report = {};
for (const line of read('../paired.jsonl').split('\n')) {
  const { split, id, format, arms } = JSON.parse(line);
  if (!['luna', 'terra'].includes(split) || format !== 'fixed') continue;
  const task = tasks.get(id);
  const oracle = translated(task.sem, task.format);
  if (!oracle) continue;
  const { source, plan } = oracle;
  const [call] = gold[id].paths[0];
  assert.equal(gold[id].paths[0].length, 1);
  const { args, value } = task.store.find(x => x.name === source && isDeepStrictEqual(x.args, call.args));
  assert.equal(call.name, source);
  for (const [arm, trials] of Object.entries(arms)) {
    const row = (report[split + '/' + arm] ??= {
      eligible: 0,
      observed: 0,
      idealExact: 0,
      idealWrong: 0,
      unresolved: 0,
      potentialGains: 0,
    });
    for (const [i, [passed]] of trials.entries()) {
      row.eligible++;
      if (misses.delete([split, arm, id, i + 1].join('/'))) continue;
      row.observed++;
      observed.set(id, hash([source, Object.entries(args).sort(), hash(value)]));
      const { text } = evaluatePlan(plan, task.tools[source], value);
      if (text === undefined) row.unresolved++;
      else if (text === gold[id].answer) {
        row.idealExact++;
        if (!passed) row.potentialGains++;
      } else row.idealWrong++;
    }
  }
}
assert.equal(misses.size, 0);
assert.equal(hash([...observed].sort()), 'e3b34735d6b1c27f3f27f6f470477d5b4ac9004f66738b4902baf379efce368f');
const [header, ...table] = read('../first-read.csv')
  .split('\n')
  .map(s => s.split(','));
for (const [key, row] of Object.entries(report)) {
  const actual = table.find(([split, arm]) => key === split + '/' + arm);
  for (const [column, n] of Object.entries(row))
    assert.equal(n, Number(actual[header.indexOf(column)]), key + '/' + column);
}
console.table(report);
