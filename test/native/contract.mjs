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
const [, preview, offer] = replay(open, { calls: [call] }, quote);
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
const firstAnswer = replay({ ...withEstimate, question: 'Q' }, { text: 'A' }).at(-1);
const [, , evidence] = replay(
  {
    open: { ...withEstimate, fresh: false, saved: firstAnswer.save },
    guidance: { ephemeral: { guests: 4 } },
  },
  { calls: [estimate] },
  { result: { price: 42 } },
);
assert.deepEqual(evidence.history, [
  { user: 'Q', assistant: 'A' },
  { call: estimate, result: { price: 42 } },
]);
assert.ok(evidence.screen.includes('guests'));

// A provider cannot reopen dispatch by ignoring the request for an answer only.
const proposal = { calls: [call] };
const lookup = { calls: [{ name: 'availability', args: {} }] };
const withLookup = { ...open, tools: ['book', 'availability'] };
const atLimit = replay(
  { open: { ...withLookup, preview: false }, maxSteps: 1, guidance: {} },
  lookup,
  { result: { available: true } },
  proposal,
);
assert.equal(atLimit.at(-2).answerOnly, true);
assert.deepEqual(atLimit.at(-1), { stop: 'max_steps' });

// Attachment and structured turns must not disclose an unverified draft, including after the last read.
for (const flags of [{ hasFiles: true }, { structured: true }]) {
  const [first, , last] = replay({ open: null, guidance: {}, maxSteps: 1, ...flags }, lookup, { result: 1 });
  assert.equal(first.stream, undefined);
  assert.equal(last.answerOnly, true);
  assert.equal(last.stream, undefined);
}
assert.deepEqual(replay({ open: null, guidance: {}, structured: true }, null).at(-1), { stop: 'error' });
const correction = replay(
  { open, guidance: { instructions: 'Reply in JSON', ephemeral: { selected: 'A' } } },
  null,
  proposal,
);
assert.ok(correction[1].generate.includes('Reply in JSON'));
assert.equal(correction[1].screen, correction[0].screen);
assert.deepEqual(correction[2], { preview: call });
const [route, chosen, read] = replay(
  { open: withLookup, tiered: true, guidance: { instructions: 'private' } },
  { text: JSON.stringify({ tier: 'advanced', confidence: 0.98 }) },
  lookup,
);
assert.ok(route.classify);
assert.ok(!route.generate.includes('private'));
assert.equal(chosen.tier, 'advanced');
assert.deepEqual(read, { read: lookup.calls[0] });

// Rechecking the actual request matters if attachments changed during host validation.
const remembered = { ...withLookup, readBindings: { availability: null } };
const seats = { result: { available: true }, readOK: true };
const saved = replay(remembered, lookup, seats, { text: 'Found' }).at(-1).save;
assert.ok(saved.messages[1].tools);
for (const facts of [{ guidance: {}, hasFiles: true }, { guidance: { ephemeral: {} } }]) {
  const next = { open: { ...remembered, fresh: false, saved }, ...facts };
  const [start, , answer, done] = replay(next, lookup, seats, { text: 'Checked' });
  assert.equal(start.history[0].previousReads, undefined);
  assert.deepEqual(answer.history.at(-1), { call: lookup.calls[0], result: seats.result });
  assert.ok(done.save.messages.every(message => !message.tools));
}

// Compression must keep each lookup with its own reply, never with the notes.
let thread = { ...remembered, question: 'Q'.repeat(6000) };
for (const result of [1, 2, 3]) {
  const { save } = replay(thread, lookup, { result, readOK: true }, { text: 'Found' }).at(-1);
  thread = { ...thread, fresh: false, saved: save };
}
const [, resumed, finished] = replay(thread, { text: '{"summary":"Earlier","goals":[]}' }, { text: 'Done' });
assert.equal(resumed.compressionOutcome, 'accepted');
assert.deepEqual(
  resumed.history.map(pair => pair.previousReads),
  [undefined, [{ call: lookup.calls[0], result: 3 }]],
);
assert.deepEqual(
  finished.save.messages.map(message => message.messageId),
  [5, 6, 7, 8],
);

// Only storage includes the tool ID. Pad it to test both storage checks without
// also exhausting the model request or dialogue budget.
const result = '席"\\\n🥢'.repeat(512);
const entry = { ...saved.messages[1].tools[0], output: result, toolId: '' };
// In an existing message the field adds a comma instead of two braces.
const fieldBytes = Buffer.byteLength(JSON.stringify({ tools: [entry] })) - 1;
for (const extra of [-1, 0, 1]) {
  const toolId = 'x'.repeat(16 * 1024 + extra - fieldBytes);
  const bound = { ...remembered, readBindings: { availability: toolId } };
  const group = [{ ...entry, toolId }];
  const { save } = replay(bound, lookup, { result, readOK: true }, { text: 'Found' }).at(-1);
  assert.deepEqual(save.messages[1].tools, extra > 0 ? undefined : group);

  // Supply the group even when the current writer dropped it.
  save.messages[1].tools = group;
  const [next] = replay({ ...bound, fresh: false, saved: save });
  assert.deepEqual(next.history[0].previousReads, extra > 0 ? undefined : [{ call: lookup.calls[0], result }]);
}

// The dialogue budget includes the UTF-8 bytes of the lookup as a JSON field.
const observation = { result: { seats: '席"'.repeat(2400) }, readOK: true };
const previousReads = [{ call: lookup.calls[0], result: observation.result }];
const pair = { user: '', assistant: 'Found', previousReads };
const space = 16 * 1024 - Buffer.byteLength(JSON.stringify([pair]));
for (const extra of [-1, 0, 1]) {
  const question = 'Q'.repeat(space + extra);
  const { save } = replay({ ...remembered, question }, lookup, observation, { text: pair.assistant }).at(-1);
  const [next] = replay({ ...remembered, fresh: false, saved: save, question: 'Which seats?' });
  assert.deepEqual(next.history[0].previousReads, extra > 0 ? undefined : previousReads);
}
