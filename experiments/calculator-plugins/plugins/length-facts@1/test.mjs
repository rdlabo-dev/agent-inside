import assert from 'node:assert/strict';
import { lengthFacts } from '@agent-inside/plugins';

const plugin = lengthFacts();
const reading = {
  field: 'length',
  description: 'Total length of the rope in millimeters.',
  values: ['120', '1200'],
};
function facts(question) {
  return plugin.provideReadFacts({ question, ...reading });
}
assert.deepEqual(facts('at least 120 cm'), ['length(cm)>=120: false', 'length(cm)>=120: true']);
assert.equal(facts('Is the combined length at least 120 cm?'), undefined);
