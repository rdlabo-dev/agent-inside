// The only difference between the two compact meters is the opening under test.
// All four observe the original policy. They never supply a plan, tool or argument.
import assert from 'node:assert/strict';
import { candidates } from './candidates.mjs';
import { createPolicy } from './policy.mjs';
import { opening } from './opening.mjs';
import { fullPlan } from './full-plan.mjs';
import { compactPlan } from './compact-plan.mjs';

export const finalists = ['P-B5L-MN', 'H-MN', 'P-H-MN'];
const arms = candidates();
const observe = { B5L: fullPlan, H: compactPlan };
function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value ?? []));
}

export function meter(arm, defs, record) {
  assert(arm === 'B0' || finalists.includes(arm), 'Unregistered comparison');
  const config = arms[arm];
  const choose = createPolicy(config, defs, record);
  const counters = (record.meter = { removed: 0, added: 0, displayed: 0, before: 0, after: 0, direct: 0 });
  let first = true;
  return (raw, receipts, prior) => {
    const work = choose(raw, receipts, prior);
    if (first) {
      first = false;
      counters.removed = opening(raw, work.body, config.omit);
      counters.added = bytes(work.body.tools) - bytes(raw.tools);
      if (!work.after) {
        assert.equal(counters.added, 0);
        return work;
      }
      const decode = work.after;
      return {
        ...work,
        after(response) {
          Object.assign(counters, observe[config.plan](defs, response));
          return decode(response);
        },
      };
    }
    if (work.local) {
      assert.equal(work.local, 'answer');
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].decision, 'read');
      assert.equal(record.planState, 'ok');
      counters.direct++;
      return work;
    }
    // Compare serialized output bytes, including escaping but excluding unchanged slots.
    for (const [i, item] of raw.input.entries()) {
      const changed = work.body.input[i];
      if (item === changed) continue;
      assert.equal(item.type, 'function_call_output');
      assert.equal(item.call_id, changed.call_id);
      counters.displayed++;
      counters.before += bytes(item.output);
      counters.after += bytes(changed.output);
    }
    return work;
  };
}
