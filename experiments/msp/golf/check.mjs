import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { candidates, load, followup } from './load.mjs';
import { open } from './wasm.mjs';
import { score, verify } from './metric.mjs';
import { sources } from './development.mjs';
const output = {};
let seed = 123;
function choose(n) {
  return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n;
}
const pieces = [
  '\u0000',
  '💬',
  '€',
  '🙂',
  '≥20%',
  '5.',
  '3D',
  '🍎',
  'cm',
  '個',
  '1973年',
  '年',
  '9',
  'ID#17',
  '<',
  '>',
  ' a',
  ' @',
  '\n',
  '\t',
  '\u0301',
  '๑๗',
  '١٢',
  '१७',
  '１７',
  '৩',
  'カエル',
  'かえる',
  '杯',
  'の',
  '？',
  'がいる',
  'kg',
  '×',
  'or',
  'ø',
  'ف',
  'ก',
  '「',
  '」',
  '9.0',
  'kg/m²',
  ' ',
];
const fuzz = Array.from({ length: 2200 }, () =>
  Array.from({ length: choose(55) + 1 }, () => pieces[choose(pieces.length)]).join(''),
);
const repeated = ['1%', '1 ', '1', '≥1', '「', 'a', ' ', 'a🛶'];
for (const pat of repeated) fuzz.push(pat.repeat(Math.floor(16384 / Buffer.byteLength(pat))));
for (const spec of [...candidates, ...followup]) {
  const { name, parse, size } = await load(spec);
  const sets = {};
  for (const [title, rows] of Object.entries(sources)) sets[title] = score(rows, parse);
  const other = size.beforeOz ? open(readFileSync('dist/' + name + '.raw.wasm')) : null;
  for (const text of [...fuzz, ...sources.first.map(x => x[1]), ...sources.dev.map(x => x[1])]) {
    const result = parse(text);
    verify(text, result);
    if (other) assert.deepEqual(other(text), result);
    parse('22 mm');
    assert.deepEqual(parse(text), result);
  }
  if (['tiny', 'micro', 'small', 'rules', 'preserved', 'phrase'].includes(name))
    assert.equal(sets.first.exact, sources.first.length);
  output[name] = { size, sets, stress: fuzz.length };
}
console.log(JSON.stringify(output, null, 2));
