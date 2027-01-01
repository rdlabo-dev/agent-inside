import assert from 'node:assert/strict';
import { lengthComparison } from '@agent-inside/length-comparison';
import { calculate } from './tests/invoke.mts';

const plugin = lengthComparison();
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
