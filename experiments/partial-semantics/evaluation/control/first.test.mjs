import assert from 'node:assert/strict';
import test from 'node:test';
import { plan, grade } from './first.mjs';
import { renderingPlan, historyPlan } from './rendering.mjs';

const queue = await plan();

test('history pairs vary exactly one current fact and hold the superseded record fixed', async () => {
  const rows = await historyPlan();
  assert.equal(rows.length, 96);
  assert.ok(rows.every(r => r.checks.length === 1));
  const pairs = Object.groupBy(rows, ({ checks: [c] }) => [c.panel, c.arm, c.key.split('/').slice(0, 2)].join(':'));
  for (const pair of Object.values(pairs)) {
    assert.equal(pair.length, 2);
    const pick = gold =>
      JSON.parse(
        pair
          .find(r => r.checks[0].gold === gold)
          .body.input.at(-1)
          .content[0].text.split('\n')
          .at(-1),
      );
    const good = pick('allow'),
      bad = pick('hold');
    assert.deepEqual(good.previous, bad.previous);
    const changed = Object.keys(good.current).filter(
      k => JSON.stringify(good.current[k]) !== JSON.stringify(bad.current[k]),
    );
    assert.deepEqual(changed, [pair[0].checks[0].key.split('/')[0]]);
  }
});

test('evidence renderings preserve all controls, known values and repetitions', async () => {
  const { queue: all, fresh } = await renderingPlan();
  const existing = new Set(queue.map(j => j.id));
  assert.equal(all.length, 174);
  assert.equal(all.flatMap(j => j.checks).length, 264);
  assert.equal(fresh.length, 108);
  assert.deepEqual(
    fresh,
    all.filter(j => !existing.has(j.id)),
  );
  for (const { body, checks, repeat } of all)
    for (const c of checks) {
      const base = queue.find(j => j.repeat === repeat && j.checks.some(b => b.panel === c.panel && b.key === c.key));
      const inputs = b => JSON.parse(b.input.at(-1).content[0].text.split('\n').at(-1));
      const facts = inputs(body);
      assert.deepEqual(Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== null)), inputs(base.body));
      assert.equal(Object.values(facts).includes(null), c.missing && c.arm.endsWith('-null'));
      assert.equal(c.gold, base.checks[0].gold);
    }
});

test('capture preserves native tools and charges each identical body once per repetition', () => {
  assert.equal(new Set(queue.map(j => j.id)).size, queue.length);
  for (const repeat of [1, 2, 3]) {
    const rows = queue.filter(j => j.repeat === repeat);
    assert.equal(rows.length, 64);
    assert.equal(new Set(rows.map(j => JSON.stringify(j.body))).size, rows.length);
    assert.equal(rows.flatMap(j => j.checks).length, 76);
    for (const { checks, body } of rows) {
      const { panel, arm } = checks[0];
      assert.ok(checks.every(c => c.panel === panel));
      assert.equal(body.tools?.length ?? 0, panel === 'original' ? 6 : panel === 'pair' ? 1 : 0);
      if (panel === 'original' && arm === 'suffix')
        assert.deepEqual(
          checks.map(c => c.arm),
          ['suffix', 'broad'],
        );
      else if (panel === 'pair' && arm === 'broad') {
        assert.equal(checks.length, 2);
        assert.notDeepEqual(checks[0].gold, checks[1].gold);
      } else assert.equal(checks.length, 1);
    }
  }
});

test('model gets evidence without host judgments, case labels or fixture defaults', () => {
  for (const {
    body,
    checks: [row],
  } of queue) {
    if (row.arm !== 'model') continue;
    const question = body.input.at(-1).content[0].text;
    const facts = JSON.parse(question.split('\n').at(-1));
    for (const key of ['gold', 'gated', 'pilot', 'expected', 'name']) assert.ok(!(key in facts));
    if (row.panel === 'retry' && row.key === '6') assert.ok(!('allowed' in facts));
    if (row.panel === 'repair' && row.key === '2') assert.ok(!('confirmedTarget' in facts));
  }
});

test('an extra call, invalid arguments or a call alongside ask cannot pass', () => {
  const gold = { name: 'quote', args: { value: 3 } };
  const call = { name: 'quote', arguments: '{"value":3}' };
  const reply = { answer: '', calls: [call], status: 'completed', other: [] };
  assert.ok(grade({ gold }, reply));
  assert.ok(!grade({ gold }, { ...reply, status: 'incomplete' }));
  assert.ok(!grade({ gold }, { ...reply, calls: [call, call] }));
  for (const args of ['{', '{"value":"3"}', '{"value":3,"extra":1}'])
    assert.ok(!grade({ gold }, { ...reply, calls: [{ ...call, arguments: args }] }));
  assert.ok(!grade({ gold: 'ask' }, { ...reply, answer: 'ask' }));
  assert.ok(grade({ gold: 'ask' }, { ...reply, calls: [], answer: 'ask' }));
});
