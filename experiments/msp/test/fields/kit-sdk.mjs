// Replay every distinct synthetic case through Agent Inside and the real
// provider serializer. The transport stub only captures the outgoing body.
import assert from 'node:assert/strict';
import { turn, serialize } from './sdk.mjs';
import { user, load } from './tokens.mjs';
import { receipts, sha } from '../../meter/variants.mjs';
import { attach } from '../../dist/kit.mjs';

const inputs = load('dist/inputs.json');
const followup = load('dist/equation-inputs.json');
const plan = load('dist/equation-plan.json');
const cases = new Map([...inputs, ...followup].map(x => [x.id, x]));
let checked = 0;
for (const x of cases.values()) {
  const { base, full } = x;
  const calls = base.input.filter(y => y.type === 'function_call');
  const reads = receipts(base);
  const tools = {};
  for (const [i, { name, value }] of reads.entries()) {
    const keys = Object.keys(x.visible[name]?.properties ?? {});
    assert(keys.length <= 1);
    const [field] = keys;
    const [description, schema] = full[name].split('\nOutput: ');
    // The serialized tool result orders keys independently of the schema.
    const fields = Object.keys(JSON.parse(schema).properties);
    const label = x.visible[name]?.properties[field]?.description;
    const tool = (tools[name] ??= { description, label, field, rows: [] });
    tool.rows.push({
      id: JSON.parse(calls[i].arguments).id,
      value: Object.fromEntries(fields.map(key => [key, value[key]])),
    });
  }
  const {
    visible,
    initial,
    final,
    full: actual,
    notes,
  } = await turn({
    q: user(base).text,
    cap: reads.length,
    tools,
  });
  assert.deepEqual(actual, full);
  for (const [name, { properties }] of Object.entries(x.visible)) {
    for (const [key, { description }] of Object.entries(properties)) {
      assert.equal(notes[name][key], description);
    }
  }
  assert.deepEqual(await serialize(final, base.model), base);
  const job = plan.plan.find(item => item.id === x.id);
  if (!job) continue;
  assert.equal(attach(initial, visible, true), initial);
  assert.equal(attach(final, visible, false), final);
  assert.equal(attach(final, new Map(), true), final);
  const updated = attach(final, visible, true);
  const body = await serialize(updated, base.model);
  const expected = job.seq.find(a => a.methods.includes('convert'));
  assert.equal(sha(body), expected.hash, x.id);
  assert.deepEqual(body, plan.requests[expected.hash]);
  assert.deepEqual(await serialize(final, base.model), base);
  checked++;
}
assert.equal(checked, followup.length);
console.log(JSON.stringify({ sdkTurns: cases.size, checkedHashes: checked, realTransport: false }));
