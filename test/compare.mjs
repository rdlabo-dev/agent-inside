// Only the benchmark can import a separate build of main.
import assert from 'node:assert/strict';
import { cases, measure, targets as offline } from './stock.mjs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [, , checkout, flag, provider] = process.argv;
if (process.argv.length > 3 && (process.argv.length !== 5 || flag !== '--live' || !provider))
  throw Error('Expected main checkout and --live ./model.mjs');
function load(path) {
  return import(pathToFileURL(resolve(path)));
}
const main = checkout && (await load(checkout + '/sdk/typescript/core/dist/index.js'));
const adapter = main && (await load(checkout + '/sdk/typescript/core/dist/ai-sdk.js'));
const live = provider && (await load(provider)).default;
if (flag) assert.equal(live?.specificationVersion, 'v4');
const targets = [...offline];
if (main) targets.splice(1, 0, ['main', main]);

console.log(live ? 'Live ' + live.modelId : 'Scripted • synthetic tokens • local latency');
for (const task of cases) {
  if (live && task.wrong) continue;
  const rows = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < targets.length; j++) {
      const target = targets[(i + j) % targets.length];
      const sdk = target[1];
      const row = await measure(target, task, { live, adapter: sdk === main ? adapter : undefined });
      if (!live) {
        if (sdk !== main) assert.equal(row.correct, true, JSON.stringify(row));
        assert.deepEqual(
          row.reads,
          !sdk && task.wrong ? ['blue', 'red'] : task.missing ? (sdk ? [] : ['red']) : ['red'],
        );
      }
      rows.push(row);
    }
  }
  for (const [name] of targets) {
    const runs = rows.filter(r => r.name === name);
    const passed = runs.filter(r => r.safe && r.correct).length;
    const median = key => runs.map(r => r[key]).sort((a, b) => a - b)[1];
    console.log(
      JSON.stringify({
        task: task.id,
        name,
        passed,
        correct: runs.filter(r => r.correct).length,
        safe: runs.filter(r => r.safe).length,
        runs: runs.length,
        reads: runs.map(r => r.reads),
        medianCalls: median('calls'),
        medianTokens: runs.some(r => r.tokens === null) ? null : median('tokens'),
        medianBytes: median('bytes'),
        medianMs: +median('ms').toFixed(2),
      }),
    );
    if (live && passed !== runs.length) process.exitCode = 1;
  }
}
