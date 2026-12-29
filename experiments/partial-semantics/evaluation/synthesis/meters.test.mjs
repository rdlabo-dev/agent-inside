import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finalists, meter } from './meters.mjs';

const defs = {
  scan: {
    input: {},
    output: {
      rows: [{ code: ['string', 'Key'], level: ['number', 'Reading'] }, 'Readings'],
      done: ['boolean', 'All pages'],
    },
    layout: { list: 'rows', id: 'code', complete: 'done' },
  },
};
const raw = {
  input: [
    { role: 'developer', content: 'Verify current facts with authorized tools. Keep codes.' },
    { role: 'user', content: 'How many readings?' },
  ],
  tools: [{ name: 'scan', parameters: { properties: {} } }],
};

for (const arm of finalists) {
  test(arm + ' observes the proposal, preserves service inputs and abstains on a partial page', () => {
    for (const done of [true, false]) {
      const record = { proposals: [] };
      const next = meter(arm, defs, record);
      const first = next(raw, [], []);
      const plan = arm.includes('B5L') ? { aggregate: ['count'], render: 'scalar' } : { operation: 'count' };
      const response = {
        type: 'function_call',
        call_id: '1',
        name: 'scan',
        arguments: JSON.stringify({ _plan: plan }),
      };
      const [call] = first.after({ output: [response] }).output;
      assert.deepEqual(JSON.parse(call.arguments), {});
      assert.equal(record.meter.removed, arm.startsWith('P-') ? 44 : 0);
      assert(record.meter.added > 0);
      assert.equal(record.meter.declared, 1);
      assert.equal(record.meter.filled ?? record.meter.aggregate, 1);
      const value = { done, rows: [{ code: 'a', level: 0 }] };
      const slot = { type: 'function_call_output', call_id: '1', output: JSON.stringify(value) };
      const receipt = { decision: 'read', name: 'scan', args: {}, value };
      const follow = { input: [...raw.input, call, slot] };
      record.proposals.push({ args: {} });
      const result = next(follow, [receipt], []);
      assert.equal(record.meter.direct, Number(done));
      if (done) assert.equal(result.text, '1');
      else assert.deepEqual(result.body, follow);
    }
  });
}

test('the unmodified SDK is a metered control', () => {
  const record = {};
  const choose = meter('B0', defs, record);
  assert.deepEqual(choose(raw, [], []), { body: raw });
  assert(Object.values(record.meter).every(v => v === 0));
});
