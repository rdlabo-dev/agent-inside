import { base, plan } from '../followup/design.mjs';
import { taskOf } from '../size-fallback/study.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
import { jsonSchema } from '../../../dist/A/dist/schema.js';
const cases = [];
function add(panel, key, defs, meta = {}) {
  cases.push({ panel, key, defs, ...meta });
}
function task(panel, t, key = t.key) {
  const defs = t.defs.map(d => ({
    name: d.name,
    description: d.description,
    input: jsonSchema(z.object({ id: d.inputType === 'number' ? z.number() : z.string() }).strict(), 'input'),
    schema: jsonSchema(d.outputSchema, 'output'),
  }));
  const alternative = t.level === 5;
  const needs = alternative ? [] : t.needs;
  const first = needs.length > 1 && t.exp === 1 ? needs : needs.slice(0, 1);
  const comparable =
    t.level === 3 ||
    t.level === 4 ||
    (/^group/.test(t.kind ?? '') && defs.filter(d => d.name !== 'resolve').length === 2);
  add(panel, key, defs, {
    question: t.question,
    needs,
    first,
    alternative,
    distinguish: comparable ? defs.filter(d => d.name !== 'resolve').map(d => d.name) : [],
  });
}
for (const t of base) task('base', t);
const similar = new Map(
  plan('main')
    .filter(r => r.key.startsWith('similar-'))
    .map(r => [r.key, r.task]),
);
for (const t of similar.values()) task('similar', t);
for (const group of [1, 2, 3, 4, 8, 11, 14, 15, 16])
  for (const i of [1, 2, 3]) {
    const t = taskOf(group, i, 50);
    task('catalog', t, group + '-' + i);
    const r = cases.at(-1);
    r.prior = !!t.seed;
    r.distinguish = t.defs
      .filter(d => !d.name.endsWith('Summary') && d.name !== 'checkDelivery' && group < 15)
      .map(d => d.name);
    if (r.distinguish.length < 2) r.distinguish = [];
  }
for (const [key, tools] of Object.entries(JSON.parse(gunzipSync(readFileSync('fixtures/tau.json.gz'))))) {
  const defs = Object.entries(tools).map(([name, { official, schema }]) => ({
    name,
    schema,
    description: official.description,
    input: official.parameters,
  }));
  add('tau', key, defs);
}
const old = JSON.parse(gunzipSync(readFileSync('../size-fallback/results/raw/offline.json.gz')));
for (const r of old.filter(r => r.arm === 'A' && r.log.length && /^(pad|grid|question)/.test(r.name))) {
  const defs = r.log[0].hints.map((h, j) => ({
    name: 'lookup' + j,
    description: 'Find transaction.' + 'x'.repeat(j === r.args.n - 1 ? (r.args.pad ?? 0) : 0),
    schema: JSON.parse(h),
  }));
  add('archived', r.name, defs, { question: 'x'.repeat(r.args.q ?? 5), prior: r.args.prior });
}
let seed = 633;
function random(k) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % k;
}
const special = ['', '店舗📦', 'EN/日本語', 'price"\\\n', 'amount'];
const str = { type: 'string' };
function complex(i) {
  return [
    { oneOf: [str, { type: 'boolean' }] },
    { anyOf: [str, { type: 'null' }] },
    { allOf: [str, { minLength: 1 }] },
    { type: 'object', properties: { next: { $ref: '#' } } },
    {
      type: 'array',
      items: { type: 'object', properties: { amount: { type: 'number', minimum: 0 }, unit: { enum: ['円', 'EUR'] } } },
    },
    { type: 'string', format: 'date', pattern: '[0-9]+' },
    {},
    str,
  ][i % 8];
}
for (const n of [1, 4, 8, 16, 32, 48, 52, 53, 64, 96, 128]) {
  for (const mode of ['equal', 'slope', 'outlier', 'mixed']) {
    const defs = Array.from({ length: n }, (_, i) => ({
      name: 'read' + i,
      description: special[i % 5],
      schema: {
        ...(mode === 'mixed' ? complex(i) : str),
        ...(mode === 'mixed' && i % 8 === 6
          ? {}
          : {
              description:
                'a'.repeat(
                  mode === 'equal' ? 205 : mode === 'slope' ? i * 6 : mode === 'outlier' && i % 33 === 0 ? 12000 : 100,
                ) + special[mode === 'equal' ? 0 : i % 5],
            }),
      },
    }));
    add('shapes', mode + '-' + n, defs);
  }
}
for (let j = 0; j < 100; j++)
  add(
    'property',
    'draw' + j,
    Array.from({ length: 1 + random(8) }, (_, i) => ({
      name: 'lookup' + i,
      description: special[random(5)],
      schema: { ...complex(random(8)), description: special[random(5)].repeat(random(100)) },
    })),
    { over: 1 + random(2400) },
  );
writeFileSync('fixtures/shared.json.gz', gzipSync(JSON.stringify(cases)));
console.log(
  Object.fromEntries([...new Set(cases.map(c => c.panel))].map(p => [p, cases.filter(c => c.panel === p).length])),
);
