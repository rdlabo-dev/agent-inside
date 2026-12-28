import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parse } from '../shared.mjs';
import { tests } from './equation.mjs';
import { load } from './tokens.mjs';
import { check } from './compare.mjs';
import { initSync, Turn } from '../../dist/link/equations/turn.js';

initSync({ module: readFileSync('dist/link/equations/turn_bg.wasm') });
function field(...args) {
  return JSON.parse(Turn.msp_field(...args) ?? 'null');
}
function compare(...args) {
  return JSON.parse(Turn.msp_compare(...args) ?? 'null');
}
const cases = check(field, compare);
const objects = [];
for (const { visible } of [...load('dist/inputs.json'), ...load('dist/equation-inputs.json')]) {
  for (const { properties } of Object.values(visible)) {
    for (const [k, { description }] of Object.entries(properties)) {
      const projected = field(k, description);
      assert.deepEqual(projected, parse.field(k, description));
      objects.push(projected);
    }
  }
}
for (const [q, u, want] of tests) assert.equal(Turn.msp_equation(q, u) ?? null, want, q);
console.log(JSON.stringify({ cases, objects, tests }));
