import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { loadTurn } from '../../sdk/typescript/core/dist/turn.js';

const Turn = loadTurn();
const tools = [{ name: 'book', description: '予約 🪑', action: true }, { name: 'preview_book' }];
const factsJSON = JSON.stringify(tools);
const catalog = JSON.parse(Turn.catalog(factsJSON));
assert.deepEqual(
  catalog.map(t => t.name),
  ['book', 'preview_book'],
);
assert.ok(catalog[0].description.includes(tools[0].description));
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
  id: crypto.randomUUID(),
  fresh: true,
  version: '1',
  nextId: crypto.randomUUID(),
  question: '変更 🪑',
  tools: ['book'],
  actions: { book: { id: 'booking.update' } },
  op: 'run',
  now: 10,
};
const call = { name: 'book', args: { guests: 4 } };
const quote = { terms: { revision: 'r', summary: '変更 🪑', changes: { seats: { before: 2, after: 4 } } }, now: 11 };
const [, review, preview, offer] = replay(open, { calls: [call] }, 'accept', quote);
assert.deepEqual(review.proposal, call);
assert.deepEqual(preview.preview, call);
assert.equal(offer.pending.summary, quote.terms.summary);
const approval = {
  ...open,
  fresh: false,
  saved: offer.save,
  op: 'approve',
  nextId: crypto.randomUUID(),
  actionId: offer.actionId,
  now: 11,
};
const [, claim, execute] = replay(approval, quote, { saved: true, now: 12 });
assert.ok(claim.claim && claim.save && !claim.execute);
assert.deepEqual(execute.execute, call);
assert.equal(replay(approval, quote, { saved: false, now: 12 }).at(-1).stop, 'thread_conflict');
const retry = { ...approval, saved: claim.save };
assert.deepEqual(replay(retry), [{ stop: 'thread_conflict' }]);
assert.deepEqual(replay({ ...retry, op: 'restore' }), [{ stop: 'outcome_unknown', actionId: offer.actionId }]);

// Previously stored receipts keep their spelling across bindings. Restoring never dispatches a new call.
for (const [status, expected] of [
  ['completed', 'executed'],
  ['declined', 'rejected'],
  ['not_executed', 'not_executed'],
]) {
  const saved = {
    ...offer.save,
    messages: [...offer.save.messages, { messageId: 2, role: 'assistant', content: 'Saved receipt' }],
    state: { ...offer.save.state, last: 2, pairs: 1, action: { state: 'receipt', status, id: open.nextId } },
  };
  for (const id of [open.id, 'saved']) {
    assert.deepEqual(
      replay({ ...open, op: 'restore', fresh: false, id, saved: { ...saved, state: { ...saved.state, id } } }),
      [{ actionId: open.nextId, status: expected, complete: 'Saved receipt' }],
    );
  }
}

// An old offer cannot be accepted. Only expiry releases the conversation.
const legacy = structuredClone(offer.save);
legacy.state.action.id = open.nextId;
const resume = { ...open, fresh: false, saved: legacy, now: offer.pending.expiresAt };
for (const op of ['approve', 'reject']) {
  assert.deepEqual(replay({ ...resume, op, now: resume.now - 1, actionId: open.nextId }), [
    { stop: 'thread_conflict' },
  ]);
}
assert.deepEqual(replay({ ...resume, now: resume.now - 1 }), [{ stop: 'thread_conflict' }]);
assert.deepEqual(replay({ ...resume, op: 'restore' }), [{ empty: true }]);
assert.deepEqual(replay(resume), replay(open));
for (const id of ['broken', 'v1.' + crypto.randomUUID() + '.' + open.nextId]) {
  const saved = structuredClone(legacy);
  saved.state.action.id = id;
  assert.deepEqual(replay({ ...resume, saved }), [{ stop: 'thread_conflict' }]);
}
const custom = structuredClone(claim.save);
custom.state.id = 'saved';
custom.state.action.id = open.nextId;
const migrated = { ...resume, saved: custom, id: custom.state.id };
assert.deepEqual(replay({ ...migrated, op: 'restore' }), [{ stop: 'outcome_unknown', actionId: open.nextId }]);
assert.deepEqual(replay({ ...migrated, saved: { ...custom, state: { ...custom.state, action: null } } }), [
  { stop: 'thread_conflict' },
]);

const estimate = { name: 'preview_book', args: call.args };
const withEstimate = {
  ...open,
  tools: ['book', 'preview_book'],
};
const firstAnswer = replay({ ...withEstimate, question: 'Q' }, { text: 'A' }, 'accept').at(-1);
const [, , , evidence] = replay(
  {
    open: { ...withEstimate, fresh: false, saved: firstAnswer.save },
    guidance: { ephemeral: { guests: 4 } },
  },
  { calls: [estimate] },
  'accept',
  { result: { price: 42 } },
);
assert.deepEqual(evidence.history, [
  { user: 'Q', assistant: 'A' },
  { call: estimate, result: { price: 42 } },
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
const atLimit = replay(
  { open: { ...withLookup, preview: false }, maxSteps: 1, guidance: {} },
  lookup,
  'accept',
  { result: { available: true } },
  proposal,
);
assert.equal(atLimit.at(-2).answerOnly, true);
assert.deepEqual(atLimit.at(-1), { stop: 'max_steps' });
// A rejected final action cannot execute, reopen tools or bypass the completion check.
const denied = [{ open, maxSteps: 1, guidance: {} }, proposal, 'intent'];
const blocked = replay(...denied, proposal);
assert.equal(blocked.at(-2).answerOnly, true);
assert.deepEqual(blocked.at(-1), { stop: 'max_steps' });
const claimed = replay(...denied, { text: 'Booked.' }, 'intent');
assert.deepEqual(claimed.at(-2).proposal, { answer: 'Booked.' });
assert.deepEqual(claimed.at(-1), { stop: 'error' });
const readRetry = replay(
  { open: withLookup, guidance: { instructions: 'Reply in JSON' } },
  lookup,
  'intent',
  lookup,
  'intent',
  lookup,
);
assert.deepEqual(Object.keys(readRetry[1].criteria).sort(), ['accept', 'intent']);
assert.equal(readRetry[1].sources, true);
assert.doesNotMatch(readRetry[1].verdictRequest, /arguments/);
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
