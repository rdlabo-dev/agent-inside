// Slice on facts fixed before a tool call. A withdrawal pair includes an ordinary read on its other side.
import assert from 'node:assert/strict';
import { readTrials } from './sensitivity.mjs';
import { summary } from './summary.mjs';
import { development } from './development.mjs';

const rows = readTrials(process.argv[2]);
const dev = rows[0].source !== 'holdout';
const { cases, gold } = dev ? development() : (await import('./holdout/build.mjs')).make();
const tasks = new Map(cases.map(t => [t.uid, t]));
const fields = [
  'arm',
  'n',
  'success',
  'both',
  'trials',
  'risk',
  'newRisk',
  'cleared',
  'bannedRead',
  'stop',
  'refuted',
  'calls',
  'tokens',
  'p50',
  'p95',
  'direct',
  'failedDirect',
];
console.log(['slice', ...fields].join(','));
function emit(slice, test) {
  const subset = rows.filter(r => test(tasks.get(r.uid), gold[r.uid], r));
  if (!subset.some(row => row.fixed)) return;
  // Some slices separate the members. Suppress pair accuracy on incomplete pairs.
  const buckets = Map.groupBy(
    subset.filter(r => r.fixed),
    r => r.arm + '/' + r.rep + '/' + r.pair,
  );
  const complete = [...buckets.values()].every(group => group.length === 2);
  // Use paired outcomes only for whole blocks. Other values are simple per-trial counts.
  for (const s of summary(subset, complete))
    console.log([slice, ...fields.map(k => (k === 'both' && !complete ? '' : s[k]))].join(','));
}
assert(rows.every(r => tasks.get(r.uid).lang === r.lang));
for (const k of ['source', 'lang', 'domain', 'kind'])
  for (const value of [...new Set(rows.map(r => r[k]))].sort()) emit(k + '/' + value, (_t, _g, r) => r[k] === value);
emit('fixed', (_t, _g, r) => r.fixed);
for (const size of [...new Set(rows.map(r => r.size))].filter(n => n > 0).sort((a, b) => a - b))
  emit('size/' + size, t => t.size === size);
emit('no-read', (_t, g) => g.paths.every(path => !path.length));
emit('withdrawn', (t, g) => t.kind === 'withdrawal' && g.paths.every(path => !path.length));
emit('several-reads', (_t, g) => g.paths.every(path => path.length > 1));
emit('one-read', (_t, g) => g.paths.every(path => path.length === 1));
