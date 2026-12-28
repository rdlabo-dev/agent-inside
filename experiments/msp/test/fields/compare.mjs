import assert from 'node:assert/strict';
import { parse } from '../shared.mjs';
import lengths from './lengths.json' with { type: 'json' };

export function check(field, compare) {
  const summaries = [];
  for (const { case: name, source, condition, values, expected } of lengths) {
    const data = field('length', source ?? '');
    const matched = values.map(v => compare(String(v), data?.meaning.unit ?? '', condition));
    const result = matched.includes(null) ? null : matched.flatMap((r, i) => (r.matches ? [i] : []));
    assert.deepEqual(result, expected, name);
    summaries.push({ name, result, operator: matched[0]?.operator, threshold: matched[0]?.threshold });
  }
  for (const [value, unit, rule, threshold, answer] of [
    ['119.999999999999999999', 'cm', 'at least 1.2 m', '120', false],
    ['12000000000000000001', 'mm', '> 1200000000000000000 cm', '12000000000000000000', true],
    ['1.200', 'm', '1200 mm未満', '1.2', false],
    ['0.000001', 'km', 'at most 1mm', '0.000001', true],
    ['0', 'm', '≥0km', '0', true],
    ['1.001', 'm', '>1 m', '1', true],
    ['12', 'cm', '<= 120 mm', '12', true],
  ]) {
    const result = compare(value, unit, rule);
    assert.equal(result.threshold, threshold, rule);
    assert.equal(result.matches, answer, rule);
  }
  for (const [value, unit, rule] of [
    ['10', 'cm', '120 cm'],
    ['1', 'cm', 'over 2cm and under 5cm'],
    ['1', 'cm', 'not over 1cm'],
    ['1', 'cm', '約1cm以上'],
    ['1', 'cm', '>=5 g'],
    ['1', 'cm', '> -5 cm'],
    ['1', 'cm', '>=12'],
    ['1', 'cm', '120cm以上ではない'],
    ['1', 'cm', '>= 1,000 cm'],
    ['10', 'cm', '10cm以上以下'],
    ['0.1', 'mm', 'over1 cm'],
    ['1', 'm', '>1e-5 cm'],
    ['10', 'cm', 'max. 2cm'],
    ['1', 'kg', '>2cm'],
    ['1e7', 'cm', 'over 1 cm'],
    ['.1', 'cm', '>1cm'],
    ['-3', 'cm', '>1cm'],
    ['2.', 'mm', '>1mm'],
    ['02', 'mm', '>1mm'],
    ['120', 'mm', '連続した1本から120cmを取れる？'],
    ['1', 'm', '>0.0.5 m'],
  ])
    assert.equal(compare(value, unit, rule), null, rule);
  return summaries;
}

if (import.meta.main) console.log(JSON.stringify(check(parse.field, parse.compareDecimal), null, 2));
