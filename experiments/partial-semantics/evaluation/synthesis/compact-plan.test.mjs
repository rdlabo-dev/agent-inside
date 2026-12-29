import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactPlan } from './compact-plan.mjs';

const defs = {
  readStock: {
    layout: { list: 'rows', id: 'code', complete: 'all' },
    input: {},
    output: { rows: [{ code: ['string'], units: ['number'] }], all: ['boolean'] },
  },
};
function call(_plan) {
  return { type: 'function_call', name: 'readStock', arguments: JSON.stringify({ _plan }) };
}

test('count each compact operation before binding or validation', () => {
  const output = ['sum', 'count', 'avg', 'min', 'max'].map(operation => call({ operation }));
  const response = { output };
  const before = structuredClone(response);
  assert.deepEqual(compactPlan(defs, response), { declared: 5, aggregate: 5, listing: 0, unsupported: 0 });
  assert.deepEqual(compactPlan(defs, { output: [call({ operation: 'list' })] }), {
    declared: 1,
    aggregate: 0,
    listing: 1,
    unsupported: 0,
  });
  assert.deepEqual(response, before);
});

test('a missing plan contributes nothing and an unrecognized operation stays unsupported', () => {
  const output = [call(), call({}), call({ operation: 'median' }), call({ aggregate: ['count'] })];
  assert.deepEqual(compactPlan(defs, { output }), { declared: 3, aggregate: 0, listing: 0, unsupported: 3 });
});
