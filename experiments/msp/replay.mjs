// Reconstruct the two frozen schedules and score existing observations only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fixtures } from './test/fields/fixtures.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
process.chdir(root);
const baseline = JSON.parse(readFileSync('evidence/baseline.json'));
const samples = fixtures(baseline.template);

function sha(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function run(args, wasm, output) {
  const permissions = ['--permission', '--allow-fs-read=' + root];
  if (output) permissions.push('--allow-fs-write=' + root + output);
  return JSON.parse(
    execFileSync(process.execPath, [...permissions, ...args], {
      env: { ...process.env, MSP_WASM: wasm },
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    }),
  );
}

function save(path, result) {
  writeFileSync(path, JSON.stringify(result) + '\n');
}

for (const name of ['fields', 'equation']) {
  const trial = name === 'equation';
  const prefix = trial ? 'equation-' : '';
  const path = 'dist/' + prefix;
  const wasm = 'dist/' + name + '.wasm';
  const recorded = 'evidence/' + prefix + 'live.jsonl';
  const args = trial ? ['--equation'] : [];
  const expected = baseline[name];
  const events = readFileSync(recorded, 'utf8')
    .trimEnd()
    .split('\n')
    .map(line => JSON.parse(line));
  assert.equal(sha(events), expected.observations, name + ' observation drift');
  assert.equal(sha(samples[name]), expected.inputs, name + ' input drift');
  save(path + 'inputs.json', samples[name]);

  const plan = run(['test/fields/plan.mjs', ...args], wasm, path + 'plan.json');
  assert.equal(plan.sha, expected.sha, name + ' request drift');
  assert.equal(plan.requests, events.length);
  save(path + 'plan-summary.json', plan);
  const measured = run(
    ['meter/run.mjs', path + 'inputs.json', recorded, trial ? '-' : 'test/fields/reference.json', wasm],
    wasm,
  );
  assert.equal(sha(measured.raw), expected.raw, name + ' per-response drift');
  assert.equal(sha(measured.summary), expected.summary, name + ' aggregate drift');
  save(path + 'live.json', measured);
  const checked = run(['meter/verify.mjs', ...args], wasm);
  assert.equal(sha(checked), expected.verification, name + ' verification drift');
  save('dist/check-' + (trial ? 'equation' : 'live') + '.json', checked);
  const { total, groups } = checked;
  console.log(
    name,
    total.completed +
      '/' +
      total.requests +
      ' responses, input deltas matched ' +
      total.exactDifferences +
      '/' +
      total.uniqueDifferences,
  );
  for (const [group, methods] of Object.entries(groups)) {
    const rows = {};
    for (const method of Object.keys(methods)) {
      const x = measured.summary[group][method],
        m = x.measured;
      assert(m && m.n === x.expected);
      rows[method] = {
        [group === 'price' ? 'consistent' : 'correct']: (m.ok ?? m.consistent) + '/' + m.n,
        input: m.input,
        output: m.output,
        total: m.total,
        medianMs: m.medianMs,
        p95Ms: m.p95Ms,
        tokensPerCorrect: m.tokensPerSuccess?.toFixed(1) ?? '—',
      };
    }
    console.log(group);
    console.table(rows);
    if (group === 'price') console.log('Post-hoc consistency only. The manual and object inputs coincide.');
  }
}
console.log('Both recorded trials reproduced offline.');
