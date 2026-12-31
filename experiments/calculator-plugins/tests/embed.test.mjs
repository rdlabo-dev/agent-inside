import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '@agent-inside/plugins';

import panel from '../dist/panel.json' with { type: 'json' };

const { cases, ids: types, setups } = panel;

function input(question, field, description, tokens) {
  const properties = { [field]: { type: 'number', description } };
  const reads = tokens.map(t => ({ name: 'measure', properties, value: { [field]: JSON.parse(t) } }));
  return { question, reads };
}

for (const [id, question, field, description, tokens, expected] of cases) {
  test(id, () => {
    const batch = input(question, field, description, tokens);
    const before = structuredClone(batch);
    for (const ids of setups) {
      const note = install(ids);
      const answers =
        expected && ids.includes(expected[0])
          ? expected.slice(1).map(fact => ({ plugin: expected[0], field, fact }))
          : undefined;
      assert.deepEqual(note(batch), answers);
      assert.deepEqual(note(batch), answers);
      assert.deepEqual(note({ ...batch, reads: batch.reads.toReversed() }), answers?.toReversed());
    }
    assert.deepEqual(batch, before);
  });
}

test('reject stale or duplicate registration before inference', () => {
  const invalid = [['unknown@1'], [null], Array(1), null];
  for (const id of types) invalid.push([id, id], [id + '.1']);
  if (!types.includes('zero-probe@1')) invalid.push(['zero-probe@1']);
  for (const names of invalid) assert.throws(() => install(names), TypeError);
});
