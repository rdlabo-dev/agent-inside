import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parse } from '../shared.mjs';
import { load } from './tokens.mjs';
import { check } from './compare.mjs';
import { initSync, Turn } from '../../dist/link/fields/turn.js';

initSync({ module: readFileSync('dist/link/fields/turn_bg.wasm') });
const field = (...args) => JSON.parse(Turn.msp_field(...args) ?? 'null');
const compare = (...args) => JSON.parse(Turn.msp_compare(...args) ?? 'null');
const cases = check(field, compare);
const objects = [];
for (const { visible } of load('dist/inputs.json')) {
  for (const { properties } of Object.values(visible)) {
    for (const [k, { description }] of Object.entries(properties)) {
      const projected = field(k, description);
      assert.deepEqual(projected, parse.field(k, description));
      objects.push(projected);
    }
  }
}
console.log(JSON.stringify({ cases, objects }));
