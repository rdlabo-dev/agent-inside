import prompts from '../../sdk/typescript/core/dist/loop/prompts.js';
import policy from '../../sdk/typescript/core/dist/loop/policy.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { reference } from '../../eval/turn/baseline.mjs';
import { catalog, drive, initSync, Turn } from '../../eval/turn/dist/host.js';

initSync({ module: readFileSync('../eval/turn/dist/turn_probe_bg.wasm') });

// Each native process consumes the same sequence of receipts. Compare every
// request to Wasm, including proposals, reviews, approvals and the final cost.
const [host, command, ...args] = process.argv.slice(2);
let steps = 0;
function run(options, lines) {
  const input = [...lines, ''].join('\n');
  return execFileSync(command, [...args, ...options], { input, encoding: 'utf8' })
    .trimEnd()
    .split('\n')
    .map(line => JSON.parse(line));
}

function check(limit, receipts, expected, tools = catalog) {
  const requests = run([JSON.stringify(typeof limit === 'number' ? { maxSteps: limit } : limit)], [tools, ...receipts]);
  assert.deepEqual(requests, expected);
  steps += requests.length;
}

for (const { scenario } of reference) {
  const receipts = [],
    expected = [];
  await drive(scenario, (receipt, reply) => {
    receipts.push(receipt);
    expected.push(JSON.parse(reply));
  });
  check(
    { maxSteps: scenario.maxSteps ?? policy.defaultSteps, maxParallelReads: 2, maxTokens: scenario.maxTokens },
    receipts,
    expected,
  );
}

// A stopped process leaves the acquired claim behind. Replay it in a new
// process, including the same scope, without another model or write request.
const { tool, input, parameters, initialPreview, contractChange, cases } = JSON.parse(
  readFileSync('../test/fixtures/tool-contract/approval.v1.json'),
);
const actions = JSON.stringify([
  {
    name: tool,
    kind: 'action',
    contractVersion: contractChange.after,
    parameters,
  },
]);
const call = { name: tool, args: input };
const pending = {
  operation: 'op',
  question: 'book',
  state: 'pending',
  contractVersion: contractChange.after,
  call,
  previewResult: initialPreview,
};
const claimed = { ...pending, state: 'claimed' };
function resume(saved, ...values) {
  const start = { value: null, operation: 'op', journal: { question: 'book', saved } };
  const lines = [start, ...values.map(value => ({ value }))].map(row => JSON.stringify(row));
  const replay = Turn.configured(JSON.stringify({ maxSteps: 0 }), actions);
  try {
    const requests = lines.map(line => JSON.parse(replay.step(line)));
    check(0, lines, requests, actions);
    return requests;
  } finally {
    replay.free();
  }
}
const facts = { authorized: true, valid: true, revision: initialPreview.revision };
// Reuse the SDK's price, target, warning and revision changes. A new offer
// must stop here, before even requesting the decision for the old offer.
for (const { id, resumedPreview, versionAtWrite, expected } of cases) {
  const values = [resumedPreview];
  if (expected.executionCount) {
    values.push({ approved: pending, ...facts }, { claimed, ...facts });
    values.push((versionAtWrite ?? facts.revision) === facts.revision ? ['Updated'] : { status: 'version_conflict' });
  }
  const [preview, approval, claim, dispatch, reply] = resume(pending, ...values);
  assert.deepEqual(preview.preview, call, id);
  if (expected.executionCount) {
    assert.deepEqual(approval.pending, pending, id);
    assert.deepEqual(claim.claim, claimed, id);
    assert.deepEqual(dispatch.execute, [call], id);
    assert.equal(dispatch.expectedVersion, facts.revision, id);
    if (expected.writeCount) assert.equal(reply.complete, 'Updated', id);
    else assert.equal(reply.stop, 'version_conflict', id);
  } else {
    assert.equal(approval.stop, 'confirmation_required', id);
    assert.deepEqual(approval.pending.previewResult, resumedPreview, id);
    assert.ok(!approval.approve && !approval.execute && !approval.claim, id);
  }
}
for (const saved of [pending, claimed]) {
  const [stale] = resume({ ...saved, contractVersion: contractChange.before });
  assert.equal(stale.stop, contractChange.errorCode);
  assert.ok(!stale.execute && !stale.claim && !stale.reconcile);
  const incomplete = { ...saved };
  delete incomplete.previewResult;
  assert.equal(resume(incomplete)[0].stop, 'thread_conflict');
}
for (const [status, stop] of [['completed'], ['not_executed', 'not_executed'], ['unknown', 'thread_conflict']]) {
  const recovery = resume(claimed, { status, text: 'Updated' });
  assert.deepEqual(recovery[0].reconcile, call);
  assert.equal(recovery[1].stop, stop);
  assert.equal(recovery[1].complete, stop ? undefined : 'Updated');
  for (const request of recovery) assert.ok(!request.generate && !request.execute && !request.claim);
}

// JNI modified UTF-8 would corrupt non-BMP text. Include an escaped NUL.
const receipts = [null, { text: '赤ワイン 🍷\u0000' }].map(value => JSON.stringify({ value }));
const turn = Turn.configured(JSON.stringify({ maxSteps: 1 }), catalog);
try {
  check(
    1,
    receipts,
    receipts.map(input => JSON.parse(turn.step(input))),
  );
} finally {
  turn.free();
}
// Hosts accept the full uint32 range, including recovery-only turns.
for (const limit of [0, 2 ** 31, 2 ** 32 - 1]) {
  const boundary = Turn.configured(JSON.stringify({ maxSteps: limit }), catalog);
  try {
    check(limit, [receipts[0]], [JSON.parse(boundary.step(receipts[0]))]);
  } finally {
    boundary.free();
  }
}
// JNI must stop before classification at zero budget and retain the last
// provider charge when a caller cancels before submitting the response.
if (host === 'Kotlin') {
  const start = JSON.stringify({ value: null });
  const receipt = JSON.stringify({ tokens: 3, charge: { cost: 0.02 } });
  for (const [maxTokens, first, pending] of [[0, start], [10], [10, start], [10, start, receipt]]) {
    const limits = JSON.stringify({ maxTokens });
    const probe = Turn.configured(limits, catalog);
    try {
      probe.watch();
      const lines = [catalog, first, pending].filter(line => line !== undefined);
      const expected = [probe.canClassify()];
      if (first) expected.push(JSON.parse(probe.step(first)));
      expected.push(JSON.parse(probe.finish(true, pending)));
      expected.push([]); // Repeated cancellation must not emit events or charge the receipt again.
      expected.push({ ...JSON.parse(probe.usage_summary()), attempts: JSON.parse(probe.attempts()) });
      assert.equal(expected[0], maxTokens > 0);
      assert.equal(expected.at(-1).totalTokens, pending ? 3 : 0);
      expected.unshift({ ...policy, classification: prompts.classification, handoff: prompts.handoff });
      assert.deepEqual(run(['--interrupt', limits], lines), expected);
    } finally {
      probe.free();
    }
  }
}
console.log(host, reference.length, 'journeys + journal recovery + UTF-8 + step limits,', steps, 'matching requests');
