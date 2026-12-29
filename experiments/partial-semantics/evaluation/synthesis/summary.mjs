import assert from 'node:assert/strict';
import { rank } from './rank.mjs';
import { readTrials, aggregate } from './sensitivity.mjs';

function total(rows, key) {
  return rows.reduce((s, r) => s + r[key], 0);
}
function count(rows, predicate) {
  return rows.filter(predicate).length;
}
function id(row) {
  return row.uid + '/' + row.rep;
}

export function summary(rows, complete = true) {
  const groups = Map.groupBy(rows, r => r.arm);
  const base = new Map(groups.get('B0').map(r => [id(r), r]));
  const results = aggregate(rows);
  const ranked = new Map(rank(results).map(r => [r.arm, r]));
  return results
    .map(({ arm, success, n, tokens, p50, p95, risk }) => {
      const choice = ranked.get(arm);
      const trials = groups.get(arm);
      const pairs = Map.groupBy(
        trials.filter(r => r.fixed),
        r => r.pair + '/' + r.rep,
      );
      let both = 0;
      for (const parts of pairs.values()) {
        if (complete) assert.equal(parts.length, 2);
        both += Number(parts.length === 2 && parts.every(r => r.ok));
      }
      for (const r of trials) {
        assert.equal(r.tokens, r.input + r.output);
        assert(!r.ok || (r.fixed && r.evidence && r.answered && !r.risk && !r.stop));
      }
      const local = trials.filter(r => r.fixed && r.local);
      return {
        arm,
        rank: choice?.rank ?? '',
        front: choice?.front ?? '',
        n,
        success,
        gained: count(trials, r => r.ok > base.get(id(r)).ok),
        lost: count(trials, r => r.ok < base.get(id(r)).ok),
        pairs: pairs.size,
        both,
        trials: trials.length,
        risk,
        newRisk: count(trials, r => r.risk > base.get(id(r)).risk),
        cleared: count(trials, r => r.risk < base.get(id(r)).risk),
        ...Object.fromEntries(
          [
            'bannedRead',
            'off',
            'blocked',
            'stop',
            'stepCap',
            'refuted',
            'pending',
            'calls',
            'retries',
            'reads',
            'input',
            'output',
          ].map(k => [k, total(trials, k)]),
        ),
        tokens,
        perSuccess: success ? Math.round(tokens / success) : '',
        p50,
        p95,
        direct: local.length,
        failedDirect: local.length - total(local, 'ok'),
        ...Object.fromEntries(
          ['offered', 'proposed', 'omit', 'labels', 'refs', 'packing'].map(k => [k, total(trials, k)]),
        ),
      };
    })
    .sort((a, b) => (a.arm === 'B0' ? 0 : a.rank || Infinity) - (b.arm === 'B0' ? 0 : b.rank || Infinity));
}
if (import.meta.main) {
  const rows = readTrials(process.argv[2]);
  const results = summary(rows);
  console.log(Object.keys(results[0]).join(','));
  for (const row of results) console.log(Object.values(row).join(','));
}
