// Use the real Agent Inside loop and the provider's serializer with a fake
// transport. Confirm that the minimal JS kit emits the observed wire format.
import assert from 'node:assert/strict';
import { turn, serialize } from './sdk.mjs';
import { user, load } from './tokens.mjs';
import { receipts, sha } from '../../meter/variants.mjs';
import { attach } from '../../dist/kit.mjs';
const inputs = load('dist/equation-inputs.json');
const plan = load('dist/equation-plan.json');
let checked = 0;
for (const x of inputs) {
  const { base, full } = x;
  const calls = base.input.filter(y => y.type === 'function_call');
  const reads = receipts(base),
    name = reads[0].name;
  const keys = Object.keys(x.visible[name]?.properties ?? {});
  assert(keys.length <= 1);
  const [field] = keys;
  const description = full[name].split('\nOutput: ')[0];
  const label = x.visible[name]?.properties[field]?.description;
  const rows = calls.map((c, i) => ({ id: JSON.parse(c.arguments).id, value: reads[i].value }));
  const { visible, initial, final } = await turn({
    q: user(base).text,
    cap: rows.length,
    tools: { [name]: { description, label, field, rows } },
  });
  assert.deepEqual(await serialize(final, base.model), base);
  assert.equal(attach(initial, visible, true), initial);
  assert.equal(attach(final, visible, false), final);
  assert.equal(attach(final, new Map(), true), final);
  const updated = attach(final, visible, true);
  const body = await serialize(updated, base.model);
  const expected = plan.plan.find(item => item.id === x.id).seq.find(a => a.methods.includes('convert'));
  assert.equal(sha(body), expected.hash, x.id);
  assert.deepEqual(body, plan.requests[expected.hash]);
  assert.deepEqual(await serialize(final, base.model), base);
  checked++;
}
console.log(JSON.stringify({ sdkTurns: checked, checkedHashes: checked, realTransport: false }));
