import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createParser } from '../../msp.mjs';
import { equivalence, select } from '../../measurement.mjs';
import lengths from './lengths.json' with { type: 'json' };
import { load, user } from './tokens.mjs';
import { descriptions } from '../../field-hints.mjs';
import { receipts } from '../../meter/variants.mjs';

export const tests = [
  ['長さ120cmのひもを1本', 'mm', '120cm=1200mm'],
  ['Under 0.125 m.', 'mm', '0.125m=125mm'],
  ['96 rolls, 150 mm each', 'm', '150mm=0.15m'],
  ['12.5cm未満', 'm', '12.5cm=0.125m'],
  ['七本、1mm以上', 'km', '1mm=0.000001km'],
  ['1.234567890123456789 m', 'cm', '1.234567890123456789m=123.4567890123456789cm'],
  ['1 200 mm', 'cm', null],
  ['1\u00a0200 mm', 'cm', null],
  ['1\u2009234.5 mm', 'cm', null],
  ['1\u202f200 mm', 'cm', null],
  ['1 / 2 mm', 'cm', null],
  ['1 − 2 mm', 'cm', null],
  ['5 km<sup>2</sup>', 'cm', null],
  ['6 km / h', 'cm', null],
  ['16 km per hour', 'cm', null],
  ['6.50mm or 8.0 millimeters', 'cm', null],
  ['120cm', 'cm', null],
  ['120', 'cm', null],
  ['2cm × 4cm', 'mm', null],
  ['120mm or 2 m', 'cm', null],
  ['1.2.3cm', 'mm', null],
  ['10 mL', 'cm', null],
  ['1234cm2', 'mm', null],
  ['1cm²', 'mm', null],
  ['%', 'm', null],
  ['12 cm/s', 'mm', null],
  ['12 cm', 'kg', null],
  ['H12cm', 'm', null],
  ['1,200cm', 'm', null],
  ['1e3mm', 'm', null],
  ['-5cm', 'mm', null],
  ['.005mm', 'cm', null],
  ['1/3m', 'mm', null],
  ['10–20mm', 'cm', null],
  ['A: 5cm X 2mm', 'm', null],
  ['03 cm', 'km', null],
];
if (import.meta.main) {
  const parse = createParser(readFileSync('dist/equation.wasm'));
  for (const [q, u, want] of tests) assert.equal(parse.equation(q, u), want, q);
  const cases = load('dist/inputs.json').filter(x => x.group === 'fresh' || x.gold.family === 'workshop');
  const outcome = [];
  const list = lengths.filter(x => x.lang);
  for (const x of cases) {
    const reads = receipts(x.base);
    const ids = x.base.input.filter(item => item.type === 'function_call').map(c => JSON.parse(c.arguments).id);
    reads.forEach((r, i) => (r.id = ids[i]));
    const notes = descriptions(new Map(Object.entries(x.visible)), reads);
    const eq = equivalence(notes, reads, user(x.base).text, parse)?.fact ?? null;
    const rule = x.group === 'fresh' ? list.find(t => t.case === x.id).condition : '120cm以上';
    const results = select(notes, reads, ids, rule, parse);
    assert.equal(results?.join(',') ?? null, ['unknown', '不明'].includes(x.gold.answer) ? null : x.gold.answer);
    if (results === null || x.gold.kind === 'schemaA') assert.equal(eq, null);
    else assert.ok(eq, x.id);
    const changes = [
      reads.slice(1),
      [reads[1], ...reads.slice(1)],
      reads.toReversed(),
      [{ ...reads[0], name: 'other' }, ...reads.slice(1)],
      ...[
        undefined,
        null,
        [],
        {},
        { length: '20' },
        { length: Infinity },
        { length: 2 ** 54 },
        { length: 120, note: 'other unit' },
      ].map(value => [{ ...reads[0], value }, ...reads.slice(1)]),
    ];
    for (const changed of changes) assert.equal(select(notes, changed, ids, rule, parse), null);
    assert.equal(select({ ...notes, other: { length: '別の全長をmで表す。' } }, reads, ids, rule, parse), null);
    assert.equal(select(notes, reads, ids, user(x.base).text, parse), null);
    outcome.push({ id: x.id, condition: rule, fact: eq, selected: results });
  }
  console.log(JSON.stringify({ literals: tests.length, typedCases: outcome }, null, 2));
}
