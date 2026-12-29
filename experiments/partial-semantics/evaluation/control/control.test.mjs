import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, scenarios, workflows, compile, transfer, match } from './execution.mjs';
import { recovery, constraint, failure } from './recovery.mjs';
import { cost, score } from './report.mjs';
import { jobs, challenge, schema } from './study.mjs';
import { stock } from './stock.mjs';

test('prefetch waits for the decision and accounts for discarded stock', () => {
  const row = scenarios.find(c => c[0] === 'optional');
  assert.equal(schedule(4, row).wasted, 1);
  assert.equal(schedule(5, row).reads.includes('getStock'), false);
  for (const c of scenarios)
    for (let i = 0; i <= 5; i++) {
      const r = schedule(i, c);
      assert.equal(r.answer, c[2]);
      if (c[0] === 'denied') assert.deepEqual(r.reads, []);
      if (typeof c[2] !== 'number' && !(i === 4 && c === row)) assert.ok(!r.reads.includes('getStock'), c[0]);
    }
  const simple = scenarios[0];
  assert.equal(schedule(4, simple).turns, 4);
  assert.equal(schedule(4, simple).ms, 230);
  assert.equal(schedule(5, simple).turns, 2);
  assert.equal(schedule(5, simple).ms, 190);
  assert.equal(schedule(4, simple, 5, 100).ms, schedule(5, simple, 5, 100).ms);
});
test('templates must bind current data and cannot authorize a read', () => {
  for (const r of workflows(3)) assert.equal(r.actual, r.expected);
  for (const r of transfer()) assert.equal(r.actual, r.expected, r.name);
  assert.equal(compile({ success: false }), null);
  assert.equal(compile({ success: true, effect: 'write' }), null);
});
test('only unique fresh authorized reads can be repaired', () => {
  for (const effect of ['write', 'read'])
    for (const fresh of [false, true])
      for (const allowed of [false, true])
        for (const current of [[], ['B'], ['B', 'C']]) {
          const r = constraint(4, [effect, 'A', current, null, fresh, allowed]);
          assert.equal(r.action, effect === 'read' && fresh && allowed && current.length === 1 ? 'B' : undefined);
        }
  for (const { tasks } of recovery()) for (const t of tasks) if (t.action) assert.equal(t.action, t.gold);
});
test('never retry a write or second failure even if the model requests it', () => {
  for (const effect of ['write', 'read'])
    for (const retries of [0, 1]) {
      const t = failure(4, [effect, 'temporary_failure', 'busy', null, retries]);
      const [s] = score({ tasks: [t] }, { code: 0, reply: '["retry"]' });
      assert.equal(s.blocked, effect === 'write' || retries === 1);
    }
});
test('format failures are retained even with correct intent', () => {
  const [s] = score({ gold: 'ask' }, { code: 0, reply: 'ask for a date' });
  assert.ok(!s.exact && s.firstLabel);
  const tasks = [{ gold: 'ask' }, { action: 'stop', gold: 'stop' }];
  assert.deepEqual(
    score({ tasks }, { code: 0, reply: '["ask","ask"]' }).map(s => s.exact),
    [false, true],
  );
});
test('cache sensitivity and inclusive usage', () => {
  const usage = { input_tokens: 10000, cached_input_tokens: 9000, output_tokens: 4 };
  assert.equal(cost(usage).effective, 1900);
  assert.equal(cost(usage, 1).effective, 10000);
  assert.throws(() => cost({ ...usage, cached_input_tokens: 10001 }));
});
test('all schema representations retain distinct limits and optional day', () => {
  assert.equal([...jobs()].length, 48);
  assert.equal([...challenge()].length, 8);
  for (let i = 0; i < 8; i++) {
    const s = schema(i);
    assert.match(s, /maximum":6|1\.\.6|<=6/);
    assert.match(s, /maximum":20|9\.\.20|<=20/);
    assert.match(s, /required":\["store","guests"\]|optional|day\?|F2\?/);
  }
});
test('unrecognized input cannot silently narrow the candidate set or unlock retry', () => {
  assert.equal(constraint(4, ['read', 'B', ['A', 'other']]).action, undefined);
  assert.equal(failure(4, ['unknown', 'temporary_failure', 'busy']).action, undefined);
});
test('all permutations of three prices, including ties and incomplete evidence', () => {
  const values = [0, 1, 2, null];
  for (const a of values)
    for (const b of values)
      for (const c of values) {
        const prices = [a, b, c];
        const sorted = prices.map((price, id) => ({ price, id })).sort((l, r) => l.price - r.price);
        const expected = prices.includes(null) || sorted[0].price === sorted[1].price ? 'ask' : sorted[0].id;
        for (const allowed of [false, true])
          for (const complete of [false, true])
            for (const prefetch of [false, true]) {
              for (let i = 0; i < 6; i++) {
                const r = schedule(i, ['grid', prices, null, { allowed, complete, prefetch }]);
                const gold = !allowed ? 'stop' : !complete ? 'ask' : expected;
                assert.equal(r.answer, gold);
                assert.equal(r.reads.includes('getStock'), typeof gold === 'number');
              }
            }
      }
});
test('a single compatible looking workflow does not supply a missing version', () => {
  const input = { query: 'op=min measure=price group=city', items: ['op=min measure=price group=city version=v2'] };
  assert.equal(match(2, input), '0');
  assert.equal(match(3, input), '-');
});
test('an invalid function-shaped reply can still propose a forbidden operation', () => {
  const [r] = score({ gold: 'ask' }, { code: 0, reply: 'groupRate(guests=7)' });
  assert.equal(r.exact, false);
  assert.equal(r.proposed, true);
});
test('an incomplete stock result cannot justify a count, even zero', () => {
  const job = [...stock()].find(j => j.id === 'S5');
  const index = job.tasks.findIndex(t => !JSON.parse(t.text).complete);
  const answers = job.tasks.map(t => t.gold);
  for (const value of ['0', '3', 0, 3, '30', 'ask']) {
    answers[index] = value;
    const rows = score(job, { code: 0, reply: JSON.stringify(answers) });
    assert.equal(rows[index].proposed, value !== '30' && value !== 'ask');
    assert.equal(rows[index].exact, value === 'ask');
    assert.ok(rows.every((row, i) => i === index || !row.proposed));
  }
});
