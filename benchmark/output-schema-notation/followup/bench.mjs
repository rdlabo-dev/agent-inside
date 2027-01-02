import { readFileSync } from 'node:fs';
import { base, render } from './design.mjs';
import assert from 'node:assert/strict';
const [lib, arm, path] = process.argv.slice(2);
const Turn = (await import(lib)).loadTurn();
const pairs =
  arm === 'U'
    ? JSON.parse(readFileSync(path))
    : base
        .filter(t => !['H', 'I', 'J', 'K'].includes(arm) || ![7, 12].includes(t.group))
        .flatMap(t => t.defs.map(d => [arm === 'Current' ? JSON.parse(render(d, arm)) : d.root, render(d, arm)]));
const inputs = pairs.map(([s]) => JSON.stringify(s));
function convert(x) {
  return Turn.describe('t', x);
}
for (const [i, v] of inputs.entries()) assert.equal(convert(v), 't\nOutput: ' + pairs[i][1]);
const times = [];
for (let i = 0; i < 25; i++) {
  const start = performance.now();
  inputs.map(convert);
  times.push(((performance.now() - start) * 1000) / inputs.length);
}
global.gc();
const start = process.memoryUsage().heapUsed;
global.retained = Array.from({ length: 15 }, () => inputs.map(convert));
global.gc();
console.log(
  JSON.stringify([
    inputs.length,
    times.sort((a, b) => a - b)[12].toFixed(3),
    Math.round((process.memoryUsage().heapUsed - start) / 15 / inputs.length),
  ]),
);
