import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, cases, summary } from './r-counter.mjs';

const rows = [...audit()];
function result(method, id) {
  return rows.find(r => r.method === method && r.id === id);
}

test('public display can collapse raw names even when the selected row and data stay fixed', () => {
  for (const rule of ['lower', 'canonical', 'compatibility', 'spacing', 'decimal']) {
    const exact = result('prefer', rule + '/exact/none/false');
    const rendered = result('prefer', rule + '/' + rule + '/none/false');
    assert.deepEqual(exact.input.rows, rendered.input.rows);
    assert.deepEqual(exact.output, rendered.output);
    assert.equal(exact.outcome, 'correct');
    assert.equal(rendered.outcome, 'ambiguous');
    assert.equal(result('alwaysFold', exact.id).outcome, 'miss');
    assert.equal(result('contract', rendered.id).outcome, 'correctHold');
  }
});

test('preference and a required name have different outcomes even when the gate suffices', () => {
  assert.equal(result('display', 'exact/exact/single/false').outcome, 'correct');
  const required = 'exact/exact/single/true';
  assert.equal(result('display', required).outcome, 'omitted');
  assert.deepEqual(result('contract', required).output, { gate: 'North', name: 'Trio' });
});

test('the two recipient-aware methods preserve original public values and withhold every duplicate', () => {
  assert.equal(new Set([...cases()].map(c => c.id)).size, 66);
  for (const { method, output, outcome, input, gold } of rows) {
    if (method === 'contract' || method === 'full') {
      assert.equal(outcome, gold === null ? 'correctHold' : 'correct');
    }
    if (!output) continue;
    for (const [key, value] of Object.entries(output)) {
      assert(['city', 'gate', 'name'].includes(key));
      assert.equal(value, input.rows[0][key]);
    }
  }
  const counts = summary();
  assert.ok(counts.bytes.ambiguous > 0);
  assert.ok(counts.contract.bytes < counts.full.bytes);
});
