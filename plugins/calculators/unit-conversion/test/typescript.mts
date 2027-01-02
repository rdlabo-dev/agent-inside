import assert from 'node:assert/strict';
import { unitConversion } from '@agent-inside/plugins';
import { calculate } from './tests/invoke.mts';
import panel from './dist/panel.json' with { type: 'json' };

const convert = unitConversion({ dimensions: ['mass'] as const });
assert.equal(convert.id, 'unit-conversion');
const reading = ['mass', 'Shipment mass (g)', ['1250']] as const;
assert.deepEqual(calculate(convert, 'What is the shipment mass in kilograms?', ...reading), ['1.25kg']);
assert.equal(calculate(convert, 'What is the net shipment mass in kilograms?', ...reading), undefined);

assert.equal(calculate(convert, 'Is the shipment mass under 2 kg?', ...reading), undefined);

const examples = [
  ['length', 'cable'],
  ['mass', 'mass'],
  ['volume', 'rate-reported'],
  ['duration', 'minutes'],
  ['energy', 'stored-energy'],
] as const;
for (const [dimension] of examples) {
  const dimensions = [dimension];
  const plugin = unitConversion({ dimensions });
  dimensions.length = 0;
  for (const [other, id] of examples) {
    const example = panel.cases.find(row => row[0] === id);
    assert.ok(example);
    const [, question, field, description, values, expected] = example;
    assert.ok(typeof question === 'string' && typeof field === 'string' && typeof description === 'string');
    assert.ok(Array.isArray(values) && Array.isArray(expected));
    assert.deepEqual(
      calculate(plugin, question, field, description, values),
      dimension === other ? expected.slice(1) : undefined,
    );
  }
}
assert.throws(() => unitConversion({ dimensions: [] }), TypeError);
assert.throws(() => unitConversion({ dimensions: ['mass', 'mass'] }), TypeError);
// @ts-expect-error Weight is not a supported dimension name.
assert.throws(() => unitConversion({ dimensions: ['weight'] }), TypeError);
// @ts-expect-error Dimensions must be a list.
assert.throws(() => unitConversion({ dimensions: 'mass' }), TypeError);
// @ts-expect-error Null cannot stand in for an omitted list.
assert.throws(() => unitConversion({ dimensions: null }), TypeError);
// @ts-expect-error Reject misspelled options.
assert.throws(() => unitConversion({ dimension: 'mass' }), TypeError);
