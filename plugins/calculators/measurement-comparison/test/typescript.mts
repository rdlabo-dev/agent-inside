import assert from 'node:assert/strict';
import { measurementComparison } from '@agent-inside/plugins';
import { calculate } from './tests/invoke.mts';

const plugin = measurementComparison();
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
const limited = measurementComparison({ dimensions });
dimensions.pop();
assert.deepEqual(calculate(limited, '1L以上？', 'n', '容量（mL）', ['750']), ['n(L)>=1: false']);
assert.deepEqual(calculate(limited, '1.5kg未満？', 'n', '重量（g）', ['1250']), ['n(kg)<1.5: true']);
assert.equal(calculate(limited, '120cm以上？', 'n', '全長（mm）', ['1200']), undefined);
assert.throws(() => measurementComparison({ dimensions: [] }), TypeError);
assert.throws(() => measurementComparison({ dimensions: ['mass', 'mass'] }), TypeError);
