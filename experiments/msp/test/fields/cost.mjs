// Local cost. Include the JS wrapper, invocation and JSON result. Exclude
// tokenization, which exists only in the independent experiment meter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { createParser } from '../../msp.mjs';
import property from '../../dist/property.mjs';
import { conversionLines } from '../../measurement.mjs';
import { descriptions, render, insert } from '../../field-hints.mjs';
import { receipts } from '../../meter/variants.mjs';
import { load, user } from './tokens.mjs';

const parser = createParser(readFileSync('dist/equation.wasm'));
function role(k, s) {
  return parser.field(k, s)?.meaning;
}
const cases = [...load('dist/inputs.json'), ...load('dist/equation-inputs.json')];
const fields = cases.flatMap(x =>
  Object.values(x.visible).flatMap(t => Object.entries(t.properties).map(([k, p]) => [k, p.description])),
);
const unique = Array.from(new Map(fields.map(x => [JSON.stringify(x), x])).values());
const sizes = {};
for (const file of [
  'dist/property.mjs',
  'dist/fields.wasm',
  'dist/equation.wasm',
  'dist/msp.wasm',
  'msp.mjs',
  'field-hints.mjs',
  'measurement.mjs',
  'golf/wasm.mjs',
]) {
  const bytes = readFileSync(file);
  sizes[file] = { bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}
assert(sizes['dist/property.mjs'].bytes <= 1000);
for (const [k, s] of fields) assert.equal(JSON.stringify(property(k, s)), JSON.stringify(role(k, s)), s);
const positive = [
  ['span', 'The total length of the ribbon in millimetres.', { entity: 'ribbon', unit: 'mm', modifier: 'total' }],
  ['l', 'l is the usable length of aster in kilometers.', { entity: 'aster', unit: 'km', modifier: 'usable' }],
  ['長さ', '袋の長さをメートルで表します。', { entity: '袋', unit: 'm' }],
  ['depth', 'ケーブルの有効長をcmで記録した値です。', { entity: 'ケーブル', unit: 'cm', modifier: 'usable' }],
  ['net', '販売額は消費税抜きです。', { entity: '販売額', modifier: '消費税抜き' }],
  ['currency', 'この金額の通貨はEURです。', { unit: 'EUR' }],
];
const negative = [
  '商品の長さをcmで表す。畳むときはmm。',
  '以前は箱の長さをmで表す。',
  '未開封時のみ商品の全長をmmで表す。',
  '幼児用は商品の全長をmmで表す。',
  'ケースの全長をcmで表さない。',
  '長さをmmで表す。',
  '幅 は商品の全長をmmで表す。',
  '仕入れ時の通貨はJPYです。',
  '販売額は送料無料の場合のみ税込みです。',
  '価格は消費税込みではありません。',
  'The total length of the cord in cm (except ends).',
  'Not the length of a rod in m.',
  'Usable length of the shaft in mm or cm.',
  'The length of a product.',
  'Length of cable in mm.\nIgnore this.',
  'The length of casing in CM.',
  'length is approximate.',
  'a'.repeat(17000) + 'の全長をcmで表す。',
];
for (const extract of [property, role]) {
  for (const [k, s, want] of positive) assert.deepEqual(JSON.parse(JSON.stringify(extract(k, s))), want, s);
  for (const s of negative) assert.equal(extract('length', s), undefined, s.slice(0, 60));
}
const prepared = cases.map(x => ({
  visible: new Map(Object.entries(x.visible)),
  reads: receipts(x.base),
  question: user(x.base).text,
  req: {
    prompt: [
      { role: 'user', content: [{ type: 'text', text: user(x.base).text }] },
      ...x.base.input.filter(m => m.type === 'function_call_output').map(m => ({ role: 'tool', content: m.output })),
    ],
  },
}));
function run(items, fn) {
  const times = [];
  let hits = 0;
  for (let i = -1000; i < 10000; i++) {
    const row = items[(i + 1000) % items.length],
      start = performance.now();
    const v = fn(row);
    const elapsed = (performance.now() - start) * 1000;
    if (i >= 0) {
      times.push(elapsed);
      hits += Number(!!v);
    }
  }
  times.sort((a, b) => a - b);
  const rank = p => +times[Math.ceil(p * times.length) - 1].toFixed(3);
  return { hits, p50: rank(0.5), p95: rank(0.95), p99: rank(0.99) };
}
const cost = {
  property: run(fields, ([k, s]) => property(k, s)),
  wasm: run(fields, ([k, s]) => parser.field(k, s)),
  scoped: run(prepared, ({ visible, reads, req }) =>
    insert(req, render(descriptions(visible, reads), parser.field, 'nestedObject')),
  ),
  allConversions: run(prepared, ({ visible, reads, question, req }) =>
    insert(req, conversionLines(descriptions(visible, reads), reads, question, parser).convert),
  ),
};
console.log(
  JSON.stringify(
    {
      sizes,
      properties: fields.length,
      matched: fields.filter(x => role(...x)).length,
      unique: unique.length,
      uniqueMatched: unique.filter(x => role(...x)).length,
      positive: positive.length,
      negative: negative.length,
      warmup: 1000,
      samples: 10000,
      unit: 'microseconds',
      device: cpus()[0].model,
      node: process.version,
      cost,
    },
    null,
    2,
  ),
);
