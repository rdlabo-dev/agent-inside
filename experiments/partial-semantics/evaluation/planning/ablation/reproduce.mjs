// Usage: node reproduce.mjs [--check] [--table name]. No SDK, model or network.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { summarize } from './stats.mjs';
function path(s) {
  return new URL(s, import.meta.url);
}
function read(s) {
  return readFileSync(path(s), 'utf8');
}
const evidence = JSON.parse(read('evidence.json'));
const name = process.argv.includes('--table') ? process.argv[process.argv.indexOf('--table') + 1] : undefined;
const results = summarize(evidence);
for (const row of results.summary) {
  const p = results.precisionRows.find(x => x.target === row.target);
  Object.assign(row, {
    mustPctFull: (100 * row.must) / row.fullEligible,
    mayPctFull: (100 * row.may) / row.fullEligible,
    mustPctAll: (100 * row.must) / row.outOf,
    mayPctAll: (100 * row.may) / row.outOf,
    precisionQuestions: p.questions,
    precisionTrials: p.eligible,
  });
}
function cell(x) {
  if (x == null) return '';
  const v = typeof x === 'number' ? String(Math.round(x * 1e6) / 1e6) : String(x);
  return /[\r\n,"]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
}
function table(rows) {
  const fields = Object.keys(rows[0]);
  return [fields, ...rows.map(r => fields.map(k => r[k]))].map(a => a.map(cell).join(',')).join('\n') + '\n';
}
function digest(x) {
  return createHash('sha256').update(x).digest('hex');
}
const { witnesses, linkError, ...tables } = results;
function count(a, key) {
  return a.reduce((n, v) => n + v[key], 0);
}
function sums(a) {
  return Object.fromEntries(
    Object.keys(a[0])
      .filter(k => typeof a[0][k] === 'number')
      .map(k => [k, count(a, k)]),
  );
}
const masks = Object.entries(Object.groupBy(evidence.certificate, v => v.kind)).map(([kind, rows]) => ({
  kind,
  n: rows.length,
  ...sums(rows),
}));
const diagnostics = [
  { view: 'Structural', n: evidence.lookup.length, ...sums(evidence.lookup) },
  { view: 'Consensus', n: evidence.consensusChecks.length, ...sums(evidence.consensusChecks) },
];
const checks = {
  evidence: digest(JSON.stringify(evidence)),
  linkError,
  masks,
  diagnostics,
  witnesses: digest(JSON.stringify(witnesses)),
};
for (const [key, rows] of Object.entries(tables)) {
  const csv = table(rows);
  checks[key] = digest(csv);
  if (process.argv.includes('--publish') && ['summary', 'comparisons'].includes(key))
    writeFileSync(path(key + '.csv'), csv);
}
if (process.argv.includes('--publish')) {
  // One line per record for review. The checksum uses the compact JSON value.
  const lines = Object.entries(evidence).map(([key, x]) => {
    const value =
      Array.isArray(x) && x.length > 5
        ? '[\n    ' + x.map(v => JSON.stringify(v)).join(',\n    ') + '\n  ]'
        : JSON.stringify(x);
    return '  ' + JSON.stringify(key) + ': ' + value;
  });
  writeFileSync(path('evidence.json'), '{\n' + lines.join(',\n') + '\n}\n');
  writeFileSync(path('checks.json'), JSON.stringify(checks, null, 2) + '\n');
}
if (process.argv.includes('--check')) assert.deepEqual(checks, JSON.parse(read('checks.json')));
for (const key of ['summary', 'comparisons']) {
  const csv = table(tables[key]);
  if (process.argv.includes('--check')) assert.equal(csv, read(key + '.csv'));
}
if (process.argv.includes('--table')) {
  if (name === 'minima') console.log(witnesses.map(x => JSON.stringify(x)).join('\n'));
  else if (name === 'diagnostics') console.log(JSON.stringify({ masks, diagnostics, linkError }, null, 2));
  else {
    assert(
      Object.hasOwn(tables, name),
      'Expected one of ' + [...Object.keys(tables), 'minima', 'diagnostics'].join(', '),
    );
    process.stdout.write(table(tables[name]));
  }
} else {
  console.log('Paired and exhaustive checks', digest(JSON.stringify(checks)));
  console.log('Mask controls', masks);
  console.log('Structural and consensus opportunities', diagnostics);
  console.log('Separate downstream binding challenge', linkError);
}
