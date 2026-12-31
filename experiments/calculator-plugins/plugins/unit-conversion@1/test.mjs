import assert from 'node:assert/strict';
import { unitConversion } from '@agent-inside/plugins';
import panel from './dist/panel.json' with { type: 'json' };

const examples = {
  length: 'cable',
  mass: 'mass',
  volume: 'rate-reported',
  duration: 'minutes',
  energy: 'stored-energy',
};
for (const dimension of Object.keys(examples)) {
  const dimensions = [dimension];
  const plugin = unitConversion({ dimensions });
  dimensions.length = 0;
  for (const [other, id] of Object.entries(examples)) {
    const [, question, field, description, values, expected] = panel.cases.find(row => row[0] === id);
    assert.equal(plugin.matchesField(question, field, description), dimension === other);
    assert.deepEqual(
      plugin.provideReadFacts({ question, field, description, values }),
      dimension === other ? expected.slice(1) : undefined,
    );
  }
}
for (const dimensions of [[], ['mass', 'mass'], ['weight'], 'mass', null])
  assert.throws(() => unitConversion({ dimensions }), TypeError);
assert.throws(() => unitConversion({ dimension: 'mass' }), TypeError);
