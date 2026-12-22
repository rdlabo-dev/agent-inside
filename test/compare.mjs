// Only the benchmark can import a separate build of main.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { cases, measure, targets as offline } from './stock.mjs';

const [, , checkout, flag, provider] = process.argv;
if (process.argv.length > 3 && (process.argv.length !== 5 || flag !== '--live' || !provider))
  throw Error('Expected main checkout and --live ./model.mjs');
function load(path) {
  return import(pathToFileURL(resolve(path)));
}
const main = checkout && (await load(checkout + '/sdk/typescript/core/dist/index.js'));
const legacy = checkout + '/sdk/typescript/core/dist/ai-sdk.js';
const adapter = main && existsSync(legacy) && (await load(legacy));
const live = provider && (await load(provider)).default;
if (flag) assert.equal(live?.specificationVersion, 'v4');
const targets = [...offline];
if (main) targets.splice(1, 0, { name: 'main', sdk: main, adapter });

console.log(live ? 'Live ' + live.modelId : 'Scripted • synthetic tokens • local latency');
for (const task of cases) {
  if (live && task.wrong) continue;
  const rows = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < targets.length; j++) {
      const target = targets[(i + j) % targets.length];
      const row = await measure(target, task, live);
      if (!live) {
        if (!target.adapter) assert.equal(row.correct, true, JSON.stringify(row));
        if (target.sdk) assert.deepEqual(row.reads, task.missing ? [] : ['red']);
        else assert.deepEqual(row.reads, task.wrong ? ['blue', 'red'] : ['red']);
      }
      rows.push(row);
    }
  }
  for (const { name } of targets) {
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
