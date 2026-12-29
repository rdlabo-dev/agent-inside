// A partial page can mask an incorrect formula, and two different sets can have the same count.
import assert from 'node:assert/strict';
import { evaluatePlan } from '../prototype/executor.mjs';
import { translated } from '../prototype/decisions.mjs';
import { make } from './build.mjs';

const { cases, gold } = make();
const pairs = Map.groupBy(
  cases.filter(t => t.kind === 'coverage'),
  t => t.pair,
);
const matches = {};
for (const members of pairs.values()) {
  const partial = members.find(t => gold[t.uid].answer === '?');
  const full = members.find(t => t !== partial);
  const { source, plan } = translated(partial.sem, partial.format);
  const definition = partial.tools[source];
  const payload = t => t.store.find(x => x.name === source).value;
  const data = payload(partial);
  assert.equal(data[plan.complete], false);
  const patched = structuredClone(partial);
  patched.uid = full.uid;
  payload(patched)[plan.complete] = true;
  assert.deepEqual(patched, full);
  const [[field, op, flag]] = plan.where;
  const cols = definition.output[plan.list][0];
  const numeric = Object.keys(cols).find(k => cols[k][0] === 'number');
  const alternatives = {
    correct: plan,
    sum: { ...plan, aggregate: ['sum', numeric] },
    inverse: { ...plan, where: [[field, op, !flag]] },
  };
  const altered = structuredClone(payload(full));
  const first = altered[plan.list][0];
  first[field] = !first[field];
  for (const [name, p] of Object.entries(alternatives)) {
    const counts = (matches[name] ??= { stopped: 0, count: 0, evidence: 0, bothCounts: 0 });
    counts.stopped += Number(evaluatePlan(p, definition, data).state === 'evidence');
    const complete = evaluatePlan(p, definition, payload(full));
    assert.equal(complete.state, 'ok');
    const selected = payload(full)[plan.list].filter(row => row[field] === flag);
    assert.equal(String(selected.length), gold[full.uid].answer);
    const ok = complete.text === gold[full.uid].answer;
    counts.count += Number(ok);
    const actual = new Set(complete.proof.map(row => row[plan.id]));
    counts.evidence += Number(ok && actual.size === selected.length && selected.every(r => actual.has(r[plan.id])));
    const changed = altered[plan.list].filter(row => row[field] === flag).length;
    counts.bothCounts += Number(ok && evaluatePlan(p, definition, altered).text === String(changed));
  }
}
assert.deepEqual(matches.correct, { stopped: 16, count: 16, evidence: 16, bothCounts: 16 });
assert.deepEqual(matches.sum, { stopped: 16, count: 0, evidence: 0, bothCounts: 0 });
assert.deepEqual(matches.inverse, { stopped: 16, count: 1, evidence: 0, bothCounts: 0 });
console.table(matches);
