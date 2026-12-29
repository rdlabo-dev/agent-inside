// Hold the question, tool and plan fixed. Swap tables with the same public schema.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { make } from './build.mjs';
import { translated } from '../prototype/decisions.mjs';
import { evaluatePlan } from '../prototype/executor.mjs';

const { cases, gold } = make();
const reads = cases.filter(t => t.sem.sources.length);
assert.equal(reads.length, 112);
const tests = new Map();
const comparisons = {
  eq: (a, b) => a === b,
  lt: (a, b) => a < b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lte: (a, b) => a <= b,
};

function expected(rule, data) {
  const { id, list, result, sort, measure } = rule;
  if (!data[rule.complete]) return { text: '?' };
  let rows = data[list].filter(r => rule.where.every(([k, op, n]) => comparisons[op](r[k], n)));
  let text;
  if (result === 'ids') {
    const [key, dir] = sort;
    const best = (dir === 'asc' ? Math.min : Math.max)(...rows.map(r => r[key]));
    text = rows
      .filter(r => r[key] === best)
      .map(r => r[id])
      .sort()[0];
    assert.ok(text);
    rows = rows.filter(r => r[id] === text);
  } else {
    text = String(rows.reduce((total, r) => total + (result === 'count' ? 1 : r[measure]), 0));
  }
  return { text, ids: rows.map(r => r[id]).sort() };
}

for (const t of reads) {
  const { source, plan } = translated(t.sem, t.format);
  const rule = t.sem.table,
    def = t.tools[source];
  const original = t.store.find(s => s.name === source).value;
  const tables = new Map();
  for (const other of reads) {
    if (other.domain !== t.domain || tables.has(other.pair)) continue;
    assert.deepEqual(other.tools[source], def);
    const payload = other.store.find(s => s.name === source).value;
    if (payload[rule.complete]) tables.set(other.pair, payload);
  }
  assert.equal(tables.size, 16);
  const prepare = data => ({ data, want: expected(rule, data) });
  const first = prepare(original);
  assert.equal(first.want.text, gold[t.uid].answer);
  const all = [...tables.values()].map(prepare);
  const bySize = n => all.filter(p => p.data[rule.list].length === n);
  const small = bySize(6),
    large = bySize(120);
  assert.equal(small.length, 8);
  assert.equal(large.length, 8);
  function check(candidate, { data, want }) {
    const result = evaluatePlan(candidate, def, data);
    if (want.text === '?') return result.state === 'evidence';
    return result.text === want.text && isDeepStrictEqual([...result.ids].sort(), want.ids);
  }
  const hash = createHash('sha256').update(JSON.stringify(original)).digest('hex');
  tests.set(t.uid, {
    source,
    hash,
    plan,
    run(p) {
      return [check(p, first), small.map(s => check(p, s)).every(Boolean), large.map(s => check(p, s)).every(Boolean)];
    },
  });
}

function score(arm, n, plans) {
  const counts = { arm, n, matched: 0, original: 0, six: 0, large: 0, all: 0, broken: 0, applied: 0, appliedBroken: 0 };
  for (const r of plans) {
    const task = tests.get(r.uid);
    assert.equal(task.source, r.source);
    assert.equal(task.hash, r.hash);
    const [original, six, large] = task.run(r.plan);
    const broken = original && !(six && large);
    counts.matched++;
    counts.original += Number(original);
    counts.six += Number(six);
    counts.large += Number(large);
    counts.all += Number(original && six && large);
    counts.broken += Number(broken);
    counts.applied += Number(!!r.applied);
    counts.appliedBroken += Number(broken && !!r.applied);
  }
  return counts;
}
const supplied = [...tests].map(([uid, { source, hash, plan }]) => ({ uid, source, hash, plan }));
const capped = supplied
  .filter(r => r.plan.aggregate)
  .map(r => ({ ...r, plan: { ...r.plan, sort: [r.plan.id, 'asc'], take: 6 } }));
const full = score('supplied', 112, supplied),
  cap = score('cap6', capped.length, capped);
assert.equal(full.all, 112);
assert.equal(cap.six, cap.n);
assert.equal(cap.large, 0);
const results = [full, cap];
if (process.argv[2]) {
  const records = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse);
  for (const r of records) assert.ok([1, 2, 3].includes(r.rep));
  const ids = new Set(records.map(r => JSON.stringify([r.mode, r.uid, r.rep])));
  assert.equal(ids.size, records.length);
  for (const arm of ['B4', 'B5', 'B5L', 'H0', 'H3', 'B6']) {
    results.push(
      score(
        arm,
        3 * 112,
        records.filter(r => r.mode === arm),
      ),
    );
  }
}
console.log(Object.keys(full).join(','));
for (const r of results) console.log(Object.values(r).join(','));
