import assert from 'node:assert/strict';
import { candidates } from '../candidates.mjs';
import { finalists as arms } from '../meters.mjs';
import { createPolicy } from '../policy.mjs';

export function create({ arm, definitions }) {
  assert(arms.includes(arm), 'Expected a shortlisted arm. B0 bypasses the hook.');
  const candidate = candidates()[arm];
  // The simulator supplies input definitions only. String results stay opaque.
  const defs = Object.fromEntries(
    definitions.map(({ name, description, parameters }) => [name, { description, parameters }]),
  );
  let decide, record;
  return ({ step, raw, receipts, send, mark }) => {
    if (step === 0) {
      record = { proposals: [] };
      decide = createPolicy(candidate, defs, record);
    }
    const work = decide(raw, receipts, []);
    assert(!work.local && !work.after, 'The simulator owns all responses.');
    mark({ omitted: step === 0 && record.omitted, variant: record.variant, shown: record.shown.length });
    return send(work.body);
  };
}

// Run with Node 24. A local echo checks the entire serialized request and response identity.
if (import.meta.main) {
  const prefix = 'Verify current facts with authorized tools. ';
  const rest = 'Be concise.\nApplication instructions: Use the parts service.';
  const definitions = [{ name: 'listParts', description: 'List parts', parameters: { type: 'object' } }];
  const input = [
    { role: 'developer', content: prefix + rest },
    { role: 'assistant', content: 'Welcome.' },
    { role: 'user', content: 'Get the blue set' },
  ];
  const args = { set: 'blue' };
  const call = { type: 'function_call', call_id: 'one', name: 'listParts', arguments: JSON.stringify(args) };
  const table = JSON.stringify(Array.from({ length: 6 }, (_, n) => ({ repeated_description: n })));
  for (const arm of arms) {
    const hook = create({ arm, definitions });
    function check(step, messages, receipts, omit, tools = definitions) {
      const raw = { input: messages, tools };
      const expected = structuredClone(raw);
      if (omit) expected.input[0].content = messages[0].content.slice(prefix.length);
      let sent = 0;
      const reply = {};
      const answer = hook({
        step,
        raw: structuredClone(raw),
        receipts,
        send(body) {
          sent++;
          assert.equal(JSON.stringify(body), JSON.stringify(expected));
          return reply;
        },
        mark: entry => assert.deepEqual(entry, { omitted: omit, variant: 'B0', shown: 0 }),
      });
      assert.equal(sent, 1);
      assert.equal(answer, reply);
    }
    const omit = arm !== 'H-MN';
    for (const value of ['plain', table, null, { error: 'unavailable' }]) {
      check(0, input, [], omit);
      const output = typeof value === 'string' ? "'" + value + "'" : JSON.stringify(value);
      const messages = [...input, call, { type: 'function_call_output', call_id: 'one', output }];
      const receipts = [{ name: call.name, args, value, decision: 'read' }];
      check(1, messages, receipts, false);
      check(2, messages, receipts, false, []);
    }
    const history = [{ role: 'developer', content: prefix + 'Keep prior context. ' + rest }, ...input.slice(1)];
    check(0, [...history, { role: 'user', content: 'Again' }], [], omit);
    check(0, [{ role: 'developer', content: 'Other. ' + prefix + rest }], [], false);
    check(0, [{ role: 'system', content: prefix + rest }], [], false);
    console.log(arm, omit ? 'only the 44-byte opening deletion' : 'identical to B0');
  }
}
