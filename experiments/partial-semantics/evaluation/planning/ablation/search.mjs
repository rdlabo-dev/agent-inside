// Exact intervention search. Each class exposes precisely one list of stages.
// A consumer can rerun this file from the redacted stage matrix alone.
import assert from 'node:assert/strict';
import { all, recipe, targets, ids } from './mask.mjs';

export const modes = [
  'dependency-partial',
  'direct-partial',
  'dependency-strict',
  'direct-strict',
  'dependency-sequential',
  'direct-sequential',
];
export const stages = ['first', 'evidence', 'calculation', 'terminal', 'stop'];
const cache = new Map();
export function skeleton({ required, dependency, option, extra }) {
  return { required, dependency, option, extra };
}
function subset(a, b) {
  return (a & b) === a;
}
export function classes(layout, mode) {
  const key = JSON.stringify([skeleton(layout), mode]);
  if (cache.has(key)) return cache.get(key);
  const [kind, policy] = mode.split('-'),
    direct = kind === 'direct';
  const flags = recipe(layout, direct),
    found = new Map();
  for (let kept = 0; kept <= all; kept++) {
    const id = flags(kept, policy);
    if (!found.has(id)) found.set(id, { id, first: kept, last: kept, count: 0, min: [] });
    const group = found.get(id);
    group.last = kept;
    group.count++;
    // Every proper subset has a smaller unsigned integer encoding.
    if (!group.min.some(x => subset(x, kept))) group.min.push(kept);
  }
  const result = [...found.values()];
  assert.equal(
    result.reduce((s, c) => s + c.count, 0),
    65536,
  );
  cache.set(key, result);
  return result;
}
export function smallest(classes, pass) {
  // Include all incomparable minima across successful classes. No assumption
  // that adding facts can only improve an end-to-end result.
  const candidates = classes
    .filter(c => pass(c.id))
    .flatMap(c => c.min)
    .sort((a, b) => a - b);
  const kept = [];
  for (const x of candidates) if (!kept.some(m => subset(m, x))) kept.push(x);
  return kept;
}
export function search(tasks) {
  const counts = [],
    overview = [],
    witnesses = [],
    policies = [];
  for (const [target, bits] of Object.entries(targets)) {
    const kept = all ^ bits;
    for (const [left, right] of [
      ['dependency-strict', 'dependency-partial'],
      ['dependency-sequential', 'dependency-partial'],
      ['dependency-partial', 'direct-partial'],
    ]) {
      const applicable = tasks.filter(t => t.active & bits);
      const select = (m, t) => {
        const [kind, p] = m.split('-');
        return t.routes[recipe(t.shape, kind === 'direct')(kept, p)];
      };
      const rows = applicable.map(t => [select(left, t), select(right, t)]);
      const count = f => rows.filter(([x, y]) => f(x, y)).length;
      policies.push({
        target,
        left,
        right,
        n: tasks.length,
        applicable: rows.length,
        leftOK: count(x => x[1]),
        rightOK: count((x, y) => y[1]),
        gain: count((x, y) => !x[1] && y[1]),
        loss: count((x, y) => x[1] && !y[1]),
        leftFirst: count(x => x[0] & 1),
        rightFirst: count((x, y) => y[0] & 1),
        leftLocal: count(x => x[0] & 8),
        rightLocal: count((x, y) => y[0] & 8),
      });
    }
  }
  for (const mode of modes) {
    const lines = tasks.map(({ uid, shape, routes }) => {
      const buckets = classes(shape, mode);
      const full = recipe(shape)(all);
      const [possible] = routes[full];
      assert.equal(routes[0][0], 0);
      const minimum = stages.map((_, i) => {
        const bit = 1 << i;
        if (!(possible & bit)) return [];
        const m = smallest(buckets, n => routes[n][0] & bit);
        assert(m.length && !m.includes(0));
        return m;
      });
      const tested = buckets.reduce((a, b) => a + b.count, 0);
      const passing = buckets.filter(b => routes[b.id][1]).reduce((a, b) => a + b.count, 0);
      const terminal = buckets.filter(b => routes[b.id][0] & 8).reduce((a, b) => a + b.count, 0);
      return { uid, tested, passing, terminal, minimum };
    });
    for (const [i, stage] of stages.entries()) {
      const rows = lines.map(t => t.minimum[i]).filter(m => m.length);
      const count = f => rows.filter(f).length;
      const histogram = {};
      for (const m of rows) {
        const size = Math.min(...m.map(z => ids(z).length));
        histogram[size] = (histogram[size] ?? 0) + 1;
      }
      const sum = k => lines.reduce((s, t) => s + t[k], 0);
      overview.push({
        mode,
        stage,
        n: tasks.length,
        eligible: rows.length,
        multiple: count(m => m.length > 1),
        sizes: Object.entries(histogram)
          .map(([k, v]) => k + '=' + v)
          .join(' '),
        tested: sum('tested'),
        allSuccess: sum('passing'),
        allTerminal: sum('terminal'),
      });
      for (const [target, mask] of Object.entries(targets))
        counts.push({
          mode,
          stage,
          target,
          n: tasks.length,
          eligible: rows.length,
          must: count(m => m.every(x => x & mask)),
          may: count(m => m.some(x => x & mask)),
        });
    }
    for (const { uid, minimum } of lines) witnesses.push({ uid, mode, minimum });
  }
  return { counts, overview, witnesses, policies };
}
