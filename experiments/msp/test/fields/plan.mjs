// Offline schedule only. Never send these bodies from the meter or parser.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { load } from './tokens.mjs';
import { parse } from '../shared.mjs';
import { variants, sha } from '../../meter/variants.mjs';

const followup = process.argv.includes('--equation');
function order(x) {
  return sha([followup ? 'msp-length-2' : 'msp-roles-1', x]);
}
function orderBy(a, b) {
  return order(a).localeCompare(order(b));
}
const reference = load('test/fields/reference.json');
const cases = load(followup ? 'dist/equation-inputs.json' : 'dist/inputs.json');
const jobs = [],
  requests = {};
for (const sample of cases) {
  if (sample.group === 'extra') continue;
  const candidates = variants(sample, parse.field, reference, followup ? parse.equation : undefined);
  const methods = followup
    ? ['main', 'fields', 'full', 'convert', 'short', 'flat', 'lean']
    : ['fields', 'full', 'object', 'compact', sample.group === 'fresh' ? 'main' : 'manual'];
  const hashes = Map.groupBy(methods, k => candidates[k].hash);
  for (const [hash, labels] of hashes) {
    const request = candidates[labels[0]].request;
    assert(!request.tools?.length && request.store === false && request.model === 'gpt-6-luna');
    assert.equal(request.reasoning.effort, 'none');
    assert.equal(sha(request), hash);
    if (requests[hash]) assert.deepEqual(requests[hash], request);
    requests[hash] = request;
  }
  const seq = [...hashes.keys()].sort(orderBy).map(hash => ({ hash, methods: hashes.get(hash) }));
  jobs.push({ id: sample.id, group: sample.group, seq });
}
const plan = [1, 2].flatMap(rep =>
  jobs
    .slice()
    .sort((a, b) => orderBy([a.id, rep], [b.id, rep]))
    .map(({ seq, ...job }) => ({
      ...job,
      rep,
      seq: rep === 1 ? seq : [...seq].reverse(),
    })),
);
const counts = Object.fromEntries(
  [...Map.groupBy(plan, x => x.group)].map(([k, v]) => [k, v.reduce((s, a) => s + a.seq.length, 0)]),
);
const trial = { plan, requests };
writeFileSync(followup ? 'dist/equation-plan.json' : 'dist/plan.json', JSON.stringify(trial) + '\n');
console.log(
  JSON.stringify({
    counts,
    sha: sha(trial),
    questions: jobs.length,
    requests: plan.reduce((s, x) => s + x.seq.length, 0),
  }),
);
