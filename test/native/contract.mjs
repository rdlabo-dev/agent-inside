import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { loadTurn } from '../../sdk/typescript/core/dist/turn.js';

const Turn = loadTurn();
const tools = [{ name: 'book', description: '予約 🪑', estimate: true }];
const factsJSON = JSON.stringify(tools);
const catalog = JSON.parse(Turn.catalog(factsJSON));
assert.deepEqual(
  catalog.map(t => t.name),
  ['book', 'preview_book'],
);
assert.deepEqual(catalog[1].outputSchema.required, ['summary', 'changes']);
assert.equal(Turn.catalog(JSON.stringify([...tools, { name: 'preview_book' }])), undefined);
assert.equal(Turn.usage(2, 3), 5);
assert.equal(Turn.usage(undefined, 1), undefined);

function replay(...facts) {
  const lines = facts.map(value => JSON.stringify(value));
  const turn = new Turn();
  try {
    const expected = lines.map(line => JSON.parse(turn.step(line)));
    for (const [exe, ...args] of [
      ['.venv/bin/python', 'test/native/replay.py'],
      ['php', '-d', 'ffi.enable=1', '-d', 'zend.assertions=1', 'test/native/replay.php'],
      ['java', '-cp', process.argv[2], 'Replay'],
    ]) {
      const output = execFileSync(exe, args, { input: [factsJSON, ...lines].join('\n') + '\n', encoding: 'utf8' });
      assert.deepEqual(
        output
          .trim()
          .split('\n')
          .map(line => JSON.parse(line)),
        [catalog, ...expected],
        exe,
      );
    }
    return expected;
  } finally {
    turn.free();
  }
}

const open = {
  id: 't',
  fresh: true,
  version: '1',
  nextId: 'a',
  question: '変更 🪑',
  tools: ['book'],
  actions: { book: { id: 'booking.update', estimate: false } },
  op: 'run',
  now: 10,
};
const call = { name: 'book', args: { guests: 4 } };
const quote = { terms: { revision: 'r', summary: '変更 🪑', changes: { seats: { before: 2, after: 4 } } }, now: 11 };
const [, review, preview, offer] = replay(open, { calls: [call] }, 'accept', quote);
assert.deepEqual(review.proposal, call);
assert.deepEqual(preview.preview, call);
assert.equal(offer.interrupt.summary, quote.terms.summary);
const resume = {
  ...open,
  fresh: false,
  saved: offer.save,
  op: 'resume',
  nextId: 'b',
  decision: { approved: true, actionId: 'a' },
  now: 11,
};
const [, claim, execute] = replay(resume, quote, { saved: true, now: 12 });
assert.ok(claim.claim && claim.save && !claim.execute);
assert.deepEqual(execute.execute, call);
assert.equal(replay(resume, quote, { saved: false, now: 12 }).at(-1).stop, 'thread_conflict');
const retry = { ...resume, saved: claim.save };
assert.deepEqual(replay(retry), [{ stop: 'thread_conflict' }]);
assert.deepEqual(replay({ ...retry, op: 'restore' }, { status: 'unknown' }), [
  { lookup: 'book', actionId: 'a' },
  { stop: 'outcome_unknown' },
]);

const estimate = { name: 'preview_book', args: call.args };
const withEstimate = {
  ...open,
  tools: ['book', 'preview_book'],
  actions: { book: { id: 'booking.update', estimate: true } },
};
const [, estimateReview] = replay(withEstimate, { calls: [{ name: estimate.name, args: {} }] });
assert.ok(estimateReview.criteria.arguments);
assert.ok(!estimateReview.sources);
const [, , , evidence] = replay(
  {
    open: withEstimate,
    guidance: { prior: [['Q', 'A']], ephemeral: { guests: 4 } },
  },
  { calls: [estimate] },
  'accept',
  quote,
);
assert.deepEqual(evidence.history, [
  { user: 'Q', assistant: 'A' },
  { call: estimate, result: { summary: quote.terms.summary, changes: quote.terms.changes } },
]);
assert.ok(evidence.screen.includes('guests'));

// A provider cannot reopen dispatch by ignoring the request for an answer only.
const proposal = { calls: [call] };
const rejected = replay(open, proposal, 'intent', proposal, proposal);
assert.equal(rejected.at(-2).answerOnly, true);
assert.deepEqual(rejected.at(-1), { stop: 'error' });

// A completion check only classifies what the reply claims. A correction still needs the app's rules.
const [initial, check, correction, changed] = replay(
  { open, guidance: { instructions: 'Reply in JSON', ephemeral: { selected: 'A' } } },
  { text: 'Booked.' },
  'intent',
  { calls: [call] },
);
assert.deepEqual(check.proposal, { answer: 'Booked.' });
assert.deepEqual(Object.keys(check.criteria).sort(), ['accept', 'intent']);
assert.equal(check.agentBrief, undefined);
assert.equal(check.screen, undefined);
assert.ok(initial.screen.includes('selected'));
assert.equal(correction.screen, initial.screen);
assert.equal(changed.agentBrief, 'Reply in JSON');
assert.equal(changed.screen, initial.screen);

// A changed proposal or fresh evidence can resolve a rejection. Repetition alone cannot.
const revised = { ...call, args: { guests: 2 } };
const corrected = replay(open, proposal, 'arguments', { calls: [revised] }, 'accept');
assert.deepEqual(corrected.at(-1).preview, revised);
const lookup = { calls: [{ name: 'availability', args: {} }] };
const withLookup = { ...open, tools: ['book', 'availability'] };
const readRetry = replay(withLookup, lookup, 'intent', lookup, 'intent', lookup);
assert.deepEqual(Object.keys(readRetry[1].criteria).sort(), ['accept', 'intent']);
assert.equal(readRetry[1].sources, true);
assert.deepEqual(readRetry[3].proposal, lookup.calls[0]);
assert.equal(readRetry.at(-1).answerOnly, true);
for (const call of [
  { name: 'book', args: {} },
  { name: 'availability', args: { guests: 2 } },
]) {
  const [, review] = replay(withLookup, { calls: [call], fields: [] });
  assert.ok(!review.sources);
  assert.ok(review.criteria.arguments);
}
const reconsidered = replay(withLookup, proposal, 'intent', lookup, 'accept', { result: { available: 4 } }, proposal);
assert.deepEqual(reconsidered.at(-1).proposal, call);
