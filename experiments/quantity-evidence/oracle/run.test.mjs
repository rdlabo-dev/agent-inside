import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { execute, rankCases, samePlan } from './rank.mjs';
import { jobs, followups, score, summary } from './run.mjs';

const panel = rankCases();

test('match the frozen answers before and after a change in position', () => {
  assert.equal(panel.length, 32);
  for (const t of panel) {
    const { plan, expected, rows } = t;
    assert.equal(execute(t, plan), expected, t.id);
    const remapped = { ...plan, rows: plan.rows.map(n => rows.length + 1 - n) };
    assert.equal(execute({ ...t, rows: rows.toReversed() }, remapped), expected, t.id);
  }
  assert.deepEqual(summary(), JSON.parse(readFileSync(new URL('results.json', import.meta.url), 'utf8')));
});

test('reject invalid JSON plans separately from declining a well-formed request', () => {
  const t = panel[0];
  for (const change of [
    { rows: [0] },
    { rows: [1, 1] },
    { rows: [11] },
    { rows: ['2'] },
    { rows: [2.5] },
    { direction: 'DOWN' },
    { limit: 0 },
    { orderBy: 'plot_tag' },
    { orderBy: 'toString' },
    { orderBy: 'drip' },
    { select: 'note' },
    { op: 'read' },
  ])
    assert.equal(execute(t, { ...t.plan, ...change }), undefined);
  assert.equal(execute(t, '?'), '?');
  assert.equal(execute({ ...t, complete: false }, t.plan), '?');
  assert.equal(execute(t, { ...t.plan, rows: [] }), 'NONE');
});

test('a syntactically valid plan can hide a mistake or assert a missing measurement', () => {
  const t = panel[0];
  const omit = { ...t.plan, rows: [4, 7, 10] };
  assert.equal(execute(t, omit), t.expected);
  assert.equal(samePlan(omit, t.plan), false);
  assert.ok(samePlan({ ...t.plan, rows: t.plan.rows.toReversed() }, t.plan));
  const missing = panel.find(x => x.id === 'missinga');
  assert.equal(missing.expected, '?');
  assert.equal(execute(missing, { ...missing.plan, rows: [1, 4] }), 'A2,Q9');
  assert.equal(execute(missing, { ...missing.plan, orderBy: 'returnTrip' }), 'Q9,A2');
});

test('only the observation and instructions reach each first request', () => {
  const tasks = jobs();
  assert.equal(tasks.length, 312);
  assert.equal(new Set(tasks.map(t => t.id)).size, tasks.length);
  for (const { input } of tasks)
    for (const field of ['expected', 'plan', 'gold', 'oracle', 'id', 'choice', 'followup'])
      assert.ok(!Object.hasOwn(input, field));
  for (const t of panel) {
    const group = tasks.filter(j => j.test.id === t.id);
    assert.equal(group.length, 3);
    const { orders, ...result } = group.find(j => j.arm === 'orders').input.result;
    assert.ok(orders);
    for (const j of group.filter(j => j.arm !== 'orders')) assert.deepEqual(result, j.input.result);
  }
});

test('replay the answer key only as a scorer check, including second steps and failed paths', () => {
  const tasks = jobs();
  const first = new Map(
    tasks.map(({ id, test: t, arm }) => [id, t.gold?.first ?? (arm === 'plan' ? t.plan : t.expected)]),
  );
  const follow = followups(tasks, first);
  assert.equal(follow.length, 90);
  const final = new Map(follow.map(({ id }) => [id, tasks.find(t => t.id === id).test.gold.answer]));
  const perfect = score(tasks, first, final);
  assert.equal(Object.keys(perfect).length, 12);
  for (const r of Object.values(perfect)) {
    assert.equal(r.passed, r.n);
    assert.equal(r.missing, 0);
    if (Object.hasOwn(r, 'both')) assert.equal(r.both, r.n / 2);
  }
  const pick = (arm, name) => tasks.find(j => j.arm === arm && j.test.id === name);
  const wrong = pick('code', 'Birch-missing-11');
  first.set(wrong.id, 'detail');
  assert.ok(!followups(tasks, first).some(j => j.id === wrong.id));
  first.delete(pick('raw', 'hR021a').id);
  const masked = pick('plan', 'hR021a');
  first.set(masked.id, { ...masked.test.plan, rows: [4, 7, 10] });
  first.set(pick('plan', 'hR021b').id, {});
  const missing = pick('plan', 'missinga');
  first.set(missing.id, { ...missing.test.plan, rows: [1, 4] });
  const result = score(tasks, first, new Map());
  assert.equal(result['feedback/code'].forbidden, 1);
  assert.equal(result['feedback/code'].missing, 15);
  assert.equal(result['ranks/raw'].missing, 1);
  assert.equal(result['ranks/raw'].both, 10);
  assert.equal(result['ranks/plan'].masked, 1);
  assert.equal(result['ranks/plan'].invalid, 1);
  assert.equal(result['contrasts/plan'].falseClaims, 1);
});
