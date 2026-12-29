// Report 52 one-component additions on the development data.
import assert from 'node:assert/strict';
import { candidates } from './candidates.mjs';
import { readTrials, aggregate } from './sensitivity.mjs';

const results = readTrials(process.argv[2]);
const totals = new Map(aggregate(results).map(a => [a.arm, a]));
const arms = Object.entries(candidates()).filter(([, a]) => !a.probe);
function keys(c) {
  return [Number(c.omit), c.plan, Number(c.view.includes('M')), Number(c.view.includes('N'))];
}
const blocks = Map.groupBy(results, r => r.uid + '/' + r.rep);
const data = Array.from(blocks.values(), xs => Object.fromEntries(xs.map(x => [x.arm, x])));
function pct(after, before) {
  return (100 * (after / before - 1)).toFixed(3);
}

// Two-sided sign flips of each block’s net change (pair, or domain in the sensitivity check).
// Count every assignment of signs under the exchangeable-sign null. Zero pairs cancel.
function signTest(changes) {
  let sums = new Map([[0, 1]]),
    actual = 0,
    n = 0;
  for (const d of changes) {
    if (!d) continue;
    actual += d;
    n++;
    const next = new Map();
    for (const [sum, count] of sums) for (const x of [sum + d, sum - d]) next.set(x, (next.get(x) ?? 0) + count);
    sums = next;
  }
  return Array.from(sums).reduce((p, [s, k]) => p + (Math.abs(s) >= Math.abs(actual) ? k : 0), 0) / 2 ** n;
}

const contrasts = [];
for (const [from, a] of arms)
  for (const [to, b] of arms) {
    const x = keys(a),
      y = keys(b);
    const i = x.findIndex((v, i) => v !== y[i]);
    if (i === -1 || x.slice(i + 1).some((v, k) => v !== y[k + i + 1])) continue;
    if (i === 1 ? a.plan !== 'B0' : x[i] !== 0) continue;
    let gains = 0,
      losses = 0,
      changed = 0,
      riskUp = 0,
      riskDown = 0;
    const pairs = new Map();
    const domains = new Map();
    for (const row of data) {
      const r = row[from],
        s = row[to];
      if (r.trace !== s.trace) changed++;
      gains += Number(s.ok > r.ok);
      losses += Number(s.ok < r.ok);
      riskUp += Number(s.risk > r.risk);
      riskDown += Number(s.risk < r.risk);
      pairs.set(r.pair, (pairs.get(r.pair) ?? 0) + s.ok - r.ok);
      domains.set(r.domain, (domains.get(r.domain) ?? 0) + s.ok - r.ok);
    }
    const l = totals.get(from),
      r = totals.get(to);
    assert.equal(r.success - l.success, gains - losses);
    const p = signTest(pairs.values());
    contrasts.push({
      add: ['P', b.plan, 'M', 'N'][i],
      from,
      to,
      changed,
      gains,
      losses,
      delta: gains - losses,
      tokenPct: pct(r.tokens, l.tokens),
      p50Pct: pct(r.p50, l.p50),
      riskUp,
      riskDown,
      p,
      domainP: signTest(domains.values()),
    });
  }
assert.equal(contrasts.length, 52);
console.log(Object.keys(contrasts[0]).join(',') + ',adjusted,domainAdjusted');
for (const row of contrasts) {
  const adjusted = [row.p, row.domainP].map(p => Math.min(1, p * contrasts.length));
  console.log([...Object.values(row), ...adjusted].join(','));
}
