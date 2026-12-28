// Standalone offline meter. No SDK, network requests, credentials or calls
// to another process. Only matching recorded responses produce output metrics.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createParser } from '../msp.mjs';
import { variants, sha } from './variants.mjs';
import { aggregate, loadObservations } from './score.mjs';

const [casesPath = 'inputs.json', file, refPath, wasm = 'fields.wasm'] = process.argv.slice(2);
function load(path) {
  return JSON.parse(readFileSync(resolve(path), 'utf8'));
}
const samples = load(casesPath);
const parse = createParser(readFileSync(wasm));
const records =
  file && file !== '-'
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(s => JSON.parse(s))
    : [];
const lookup = loadObservations(records, samples);
const reference = refPath && refPath !== '-' ? load(refPath) : undefined;
const raw = [];
const used = new Set();
for (const sample of samples) {
  const { id, group } = sample;
  const candidates = variants(sample, parse.field, reference, parse.equation);
  const get = (hash, rep) => {
    const key = [id, hash, rep].join('/');
    const data = lookup.get(key);
    if (data) used.add(key);
    return data;
  };
  for (const [method, { hash, added, delta, changed, bytes, line }] of Object.entries(candidates)) {
    const row = { id, group, method, hash, added, delta, changed, bytes, line, observations: [], pairs: [] };
    for (const rep of [1, 2]) {
      const candidate = get(hash, rep);
      if (!candidate) continue;
      row.observations.push(candidate);
      const base = get(candidates.fields.hash, rep);
      if (base && changed) row.pairs.push({ base, candidate });
    }
    raw.push(row);
  }
}
assert.equal(used.size, records.length, 'Unmatched observation or request drift');
const summary = {};
for (const [group, rows] of Map.groupBy(raw, x => x.group)) {
  const grouped = Map.groupBy(rows, x => x.method);
  summary[group] = Object.fromEntries([...grouped].map(([k, v]) => [k, aggregate(v)]));
}
console.log(
  JSON.stringify(
    {
      cases: samples.length,
      fixture: sha(samples),
      observations: records.length,
      encoding: 'o200k_base',
      summary,
      raw,
    },
    null,
    2,
  ),
);
