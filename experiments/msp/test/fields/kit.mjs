import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createParser } from '../../msp.mjs';
import { property, equation, attach } from '../../dist/kit.mjs';
import { receipts, sha } from '../../meter/variants.mjs';
import { load, user } from './tokens.mjs';
import { tests } from './equation.mjs';
const raw = readFileSync('dist/kit.mjs');
assert(raw.length <= 5000);
const parse = createParser(readFileSync('dist/equation.wasm'));
const units = ['mm', 'cm', 'm', 'km'];
let checks = 0;
for (const [q, u, want] of tests) assert.equal(equation(q, u), want, q);
for (const from of units)
  for (const to of units) {
    for (let n = 0; n < 256; n++) {
      const number = n % 2 ? n * 127 + '.' + String(n * 7).padStart(5, '0') : String(n * 71);
      const literal = 'Is the size at least ' + number + ' ' + from + '?';
      assert.equal(equation(literal, to), parse.equation(literal, to), literal + ' in ' + to);
      checks++;
    }
  }
const digits = '5'.repeat(16320);
for (const q of [digits, digits + 'mm', '1 '.repeat(8190)]) assert.equal(equation(q, 'cm'), null);
const long = [];
for (let i = 0; i < 120; i++) {
  const t = performance.now();
  equation(digits, 'cm');
  if (i >= 20) long.push((performance.now() - t) * 1000);
}
long.sort((a, b) => a - b);
function prepare(x) {
  const text = user(x.base).text;
  const prompt = [
    { role: 'user', content: [{ type: 'text', text }] },
    ...receipts(x.base).map(({ name, value }) => ({
      role: 'tool',
      content: [{ type: 'tool-result', toolName: name, output: { type: 'json', value } }],
    })),
  ];
  return [{ prompt }, new Map(Object.entries(x.visible))];
}
const observations = readFileSync('evidence/equation-live.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(s => JSON.parse(s));
const plan = load('dist/equation-plan.json');
const cases = load('dist/equation-inputs.json');
const inputs = cases.map(prepare);
let changed = 0,
  answers = 0;
for (const [i, x] of cases.entries()) {
  const [req, schemas] = inputs[i];
  const snapshot = structuredClone(req);
  const out = attach(req, schemas, true);
  assert.deepEqual(req, snapshot);
  assert.deepEqual(out.prompt.slice(1), snapshot.prompt.slice(1));
  assert.equal(attach(req, schemas, false), req);
  assert.equal(attach(req, new Map(), true), req);
  assert.deepEqual(attach(out, schemas, true), out, 'multiple insertions');
  const text = out.prompt[0].content[0].text;
  const test = structuredClone(x.base);
  user(test).text = text;
  const hash = sha(test);
  const expected = plan.plan.find(item => item.id === x.id).seq.find(a => a.methods.includes('convert'));
  assert.equal(hash, expected.hash, x.id);
  assert.deepEqual(test, plan.requests[hash]);
  const recorded = observations.filter(o => o.id === x.id && o.hash === hash);
  assert.equal(recorded.length, 2);
  answers += recorded.length;
  changed += Number(!expected.methods.includes('fields'));
}
const [q, v] = inputs[0];
const big = { ...q, system: 'a'.repeat(65536) };
assert.equal(attach(big, v, true), big);
for (const x of [...load('dist/inputs.json'), ...cases]) {
  for (const def of Object.values(x.visible))
    for (const [k, { description: s }] of Object.entries(def.properties))
      assert.equal(JSON.stringify(property(k, s)), JSON.stringify(parse.field(k, s)?.meaning));
}
const costs = [];
for (let i = 0; i < 11000; i++) {
  const [req, schemas] = inputs[i % inputs.length];
  const t = performance.now();
  const out = attach(req, schemas, true);
  if (i >= 1000) costs.push((performance.now() - t) * 1000);
  assert.ok(out.prompt);
}
costs.sort((a, b) => a - b);
function time(n) {
  return +costs[Math.ceil(costs.length * n) - 1].toFixed(3);
}
console.log(
  JSON.stringify(
    {
      bytes: raw.length,
      gzip: gzipSync(raw, { level: 9 }).length,
      questions: cases.length,
      answers,
      converted: changed,
      unitTests: tests.length,
      decimalParity: checks,
      longDigits: { length: digits.length, samples: long.length, p95Microseconds: +long[94].toFixed(3) },
      microseconds: { warmup: 1000, samples: costs.length, p50: time(0.5), p95: time(0.95), p99: time(0.99) },
    },
    null,
    2,
  ),
);
