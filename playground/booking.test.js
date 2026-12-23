import assert from 'node:assert/strict';
import { test } from 'node:test';

export function bookingTests(create) {
  const request = 'Change my booking to four.';
  function check(trace, total, writes, guests = 2) {
    assert.equal(trace.finishReason, writes ? 'completed' : 'pending');
    assert.deepEqual(trace.args, { guests: 4 });
    assert.equal(trace.booking.tool, 'booking.update');
    assert.equal(trace.booking.total, total);
    assert.equal(trace.booking.writes, writes);
    assert.deepEqual(trace.booking.saved, { guests, total: guests === 2 ? 100 : total });
  }

  test('compression keeps the lookup visible without exposing prior messages in reviews', async t => {
    const { ask } = create(t);
    const question = '4 guests'.padEnd(8500);
    await ask(question);
    const trace = await ask(question);
    assert.equal(trace.finishReason, 'completed');
    assert.deepEqual(trace.result, ['7 pm', '8 pm']);
    assert.equal(trace.model[0]?.name, 'tables');
    assert.ok(trace.reviews.length);
    for (const { state } of trace.reviews) assert.deepEqual(Object.keys(state).sort(), ['proposal', 'question']);
  });

  test('a changed quote requires a fresh decision for the same arguments', async t => {
    const { ask } = create(t);
    const first = await ask(request);
    check(first, 200, 0);
    assert.equal(await ask('Approve'), null);
    assert.equal(await ask('Decline'), null);
    const [next, duplicate] = await Promise.all([ask('Approve', first.actionId), ask('Approve', first.actionId)]);
    assert.equal(duplicate, null);
    check(next, 220, 0);
    assert.ok(next.actionId && first.actionId && next.actionId !== first.actionId);
    assert.equal(await ask('Approve', first.actionId), null);
    const done = await ask('Approve', next.actionId);
    check(done, 220, 1, 4);
    assert.equal(done.actionStatus, 'completed');
    assert.equal(done.actionId, next.actionId);
    assert.equal(done.answer, 'Your booking has been updated to 4 guests. The total is $220.');
    assert.equal(await ask('Approve', next.actionId), null);
    for (const trace of [next, done]) {
      assert.deepEqual(trace.model, []);
      assert.deepEqual(trace.reviews, []);
    }
    check(first, 200, 0);
    check(await create(t).ask(request), 200, 0);
  });

  test('declines leave the booking unchanged and a stable quote needs only one approval', async t => {
    const { ask } = create(t);
    let first = await ask(request);
    const declined = await ask('Decline', first.actionId);
    assert.equal(declined.actionStatus, 'declined');
    assert.equal(declined.booking.writes, 0);
    assert.deepEqual(declined.booking.saved, { guests: 2, total: 100 });
    first = await ask(request);
    check(first, 200, 0);
    const next = await ask('Approve', first.actionId);
    const cancel = await ask('Decline', next.actionId);
    assert.equal(cancel.booking.writes, 0);
    assert.deepEqual(cancel.booking.saved, { guests: 2, total: 100 });
    const stable = await ask(request);
    check(stable, 220, 0);
    check(await ask('Approve', stable.actionId), 220, 1, 4);
  });
}
