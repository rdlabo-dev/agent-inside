import assert from 'node:assert/strict';
import { measurements } from '@agent-inside/plugins';
import { calculate } from './tests/invoke.mts';
import panel from './dist/panel.json' with { type: 'json' };

const convert = measurements({ dimensions: ['mass'] as const });
assert.equal(convert.id, 'measurements');
const reading = ['mass', 'Shipment mass (g)', ['1250']] as const;
assert.deepEqual(calculate(convert, 'What is the shipment mass in kilograms?', ...reading), ['1.25kg']);
assert.equal(calculate(convert, 'What is the net shipment mass in kilograms?', ...reading), undefined);

assert.deepEqual(calculate(convert, 'Is the shipment mass under 2 kg?', ...reading), ['mass(kg)<2: true']);

const examples = [
  ['length', 'cable'],
  ['mass', 'mass'],
  ['volume', 'rate-reported'],
  ['duration', 'minutes'],
  ['energy', 'stored-energy'],
] as const;
for (const [dimension] of examples) {
  const dimensions = [dimension];
  const plugin = measurements({ dimensions });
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
assert.throws(() => measurements({ dimensions: [] }), TypeError);
assert.throws(() => measurements({ dimensions: ['mass', 'mass'] }), TypeError);
// @ts-expect-error Weight is not a supported dimension name.
assert.throws(() => measurements({ dimensions: ['weight'] }), TypeError);
// @ts-expect-error Dimensions must be a list.
assert.throws(() => measurements({ dimensions: 'mass' }), TypeError);
// @ts-expect-error Null cannot stand in for an omitted list.
assert.throws(() => measurements({ dimensions: null }), TypeError);
// @ts-expect-error Reject misspelled options.
assert.throws(() => measurements({ dimension: 'mass' }), TypeError);

const plugin = measurements();
const total = 'Total length of the rope in millimeters.';

function facts(question: string) {
  return calculate(plugin, question, 'length', total, ['120', '1200']);
}

assert.deepEqual(facts('at least 120 cm'), ['length(cm)>=120: false', 'length(cm)>=120: true']);
assert.equal(facts('Is the combined length at least 120 cm?'), undefined);

const question = 'Is the usable length of the rope over 120 cm?';
const usable = 'Usable length of the rope (cm)';
assert.equal(calculate(plugin, question, 'total', total, ['120']), undefined);
assert.equal(calculate(plugin, question, 'price', 'Price (USD)', ['120']), undefined);
assert.equal(facts(question), undefined);
assert.deepEqual(calculate(plugin, 'Is the usable length of the rope at least 120 cm?', 'usable', usable, ['120']), [
  'usable(cm)>=120: true',
]);
assert.deepEqual(calculate(plugin, question, 'usable', usable, ['120']), ['usable(cm)>120: false']);

const dimensions: ('mass' | 'volume')[] = ['mass', 'volume'];
const limited = measurements({ dimensions });
dimensions.pop();
assert.deepEqual(calculate(limited, '1L以上？', 'n', '容量（mL）', ['750']), ['n(L)>=1: false']);
assert.deepEqual(calculate(limited, '1.5kg未満？', 'n', '重量（g）', ['1250']), ['n(kg)<1.5: true']);
assert.equal(calculate(limited, '120cm以上？', 'n', '全長（mm）', ['1200']), undefined);
