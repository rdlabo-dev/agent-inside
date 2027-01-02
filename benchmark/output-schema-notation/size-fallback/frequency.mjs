import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const rows = ['source,trials,requests,observed,mean,p50,p90,p95,p99,max,gt16,gt32,gt48,gt56,gt64'];
for (const file of ['../results/raw/main', '../followup/results/main', '../followup/results/repeat']) {
  const trials = gunzipSync(readFileSync(file + '.jsonl.gz'))
    .toString()
    .trim()
    .split('\n')
    .map(JSON.parse);
  const steps = trials.flatMap(t => t.steps);
  const sizes = steps
    .filter(s => s.body || s.first)
    .map(s => Buffer.byteLength(JSON.stringify(s.body ?? s.first)))
    .sort((a, b) => a - b);
  rows.push(
    [
      file,
      trials.length,
      steps.length,
      sizes.length,
      ...(sizes.length
        ? [
            Math.round(sizes.reduce((a, b) => a + b) / sizes.length),
            ...[0.5, 0.9, 0.95, 0.99, 1].map(p => sizes[Math.ceil(sizes.length * p) - 1]),
            ...[16, 32, 48, 56, 64].map(k => sizes.filter(s => s > 1024 * k).length),
          ]
        : Array(11).fill('NA')),
    ].join(','),
  );
}
writeFileSync('results/baseline-frequency.csv', rows.join('\n') + '\n');
