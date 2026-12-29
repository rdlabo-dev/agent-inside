// Aggregate the simple, unquoted trials CSV emitted by syn-collect.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rank } from './rank.mjs';

export function readTrials(file) {
  const [header, ...lines] = readFileSync(file, 'utf8').trimEnd().split(/\r?\n/u);
  const fields = header.split(',');
  const labels = new Set(['uid', 'pair', 'lang', 'source', 'domain', 'kind', 'arm', 'state', 'trace', 'fault']);
  return lines.map(line => {
    const values = line.split(',');
    assert.equal(values.length, fields.length);
    return Object.fromEntries(fields.map((k, i) => [k, labels.has(k) ? values[i] : Number(values[i])]));
  });
}

export function aggregate(rows, fixedCostsOnly = false) {
  const groups = Map.groupBy(rows, r => r.arm);
  const results = [];
  let population;
  for (const [arm, trials] of groups) {
    trials.sort((a, b) => a.uid.localeCompare(b.uid) || a.rep - b.rep);
    const keys = trials.map(t => [t.uid, t.rep, t.fixed]);
    assert(!trials.some((t, i) => i && trials[i - 1].uid === t.uid && trials[i - 1].rep === t.rep), 'Duplicate trial.');
    population ??= keys;
    assert.deepEqual(keys, population, 'All arms must cover the same trials.');
    const fixed = trials.filter(t => t.fixed);
    // Isolate the cost change. Keep the full safety counts and trace equivalence.
    const charged = fixedCostsOnly ? fixed : trials;
    const times = charged.map(t => t.ms).sort((a, b) => a - b);
    const n = times.length;
    if (!fixed.length) continue;
    results.push({
      arm,
      success: fixed.reduce((s, t) => s + t.ok, 0),
      n: fixed.length,
      tokens: charged.reduce((s, t) => s + t.tokens, 0),
      p50: (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2,
      p95: times[Math.ceil(n * 0.95) - 1],
      risk: trials.reduce((s, t) => s + t.risk, 0),
      disqualified: trials.some(t => t.incident === 1),
      signature: createHash('sha256')
        .update(JSON.stringify(trials.map(t => t.trace)))
        .digest('hex'),
    });
  }
  return results;
}

if (import.meta.main) {
  const rows = readTrials(process.argv[2]);
  const fields = ['arm', 'rank', 'success', 'n', 'tokens', 'p50', 'p95', 'risk'];
  console.log(['slice', ...fields].join(','));
  function emit(slice, summary) {
    if (!summary.length) return;
    for (const r of rank(summary)) console.log([slice, ...fields.map(k => r[k])].join(','));
  }
  emit('all', aggregate(rows));
  emit('fixed-cost', aggregate(rows, true));
  for (const key of ['source', 'lang', 'domain', 'rep', 'kind']) {
    const keep = key === 'lang';
    for (const value of [...new Set(rows.map(r => r[key]))].sort()) {
      const slice = (keep ? '' : 'without-') + key + '/' + value;
      emit(slice, aggregate(rows.filter(r => (r[key] === value) === keep)));
    }
  }
}
