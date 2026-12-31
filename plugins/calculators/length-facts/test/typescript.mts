import assert from 'node:assert/strict';
import { lengthFacts } from '@agent-inside/length-facts';

const plugin = lengthFacts();
const reading = {
  field: 'length',
  description: 'Total length of the rope in millimeters.',
  values: ['120', '1200'],
};

function facts(question: string) {
  return plugin.provideReadFacts({ question, ...reading });
}

assert.deepEqual(facts('at least 120 cm'), ['length(cm)>=120: false', 'length(cm)>=120: true']);
assert.equal(facts('Is the combined length at least 120 cm?'), undefined);

const question = 'Is the usable length of the rope over 120 cm?';
const description = 'Usable length of the rope (cm)';
assert.equal(plugin.matchesField(question, 'total', reading.description), false);
assert.equal(plugin.matchesField(question, 'usable', description), true);
assert.equal(plugin.matchesField(question, 'price', 'Price (USD)'), false);
assert.equal(facts(question), undefined);
assert.deepEqual(
  plugin.provideReadFacts({
    question: 'Is the usable length of the rope at least 120 cm?',
    field: 'usable',
    description,
    values: ['120'],
  }),
  ['usable(cm)>=120: true'],
);
assert.deepEqual(plugin.provideReadFacts({ question, field: 'usable', description, values: ['120'] }), [
  'usable(cm)>120: false',
]);
