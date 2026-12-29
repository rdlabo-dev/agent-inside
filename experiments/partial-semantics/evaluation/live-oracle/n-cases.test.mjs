import assert from 'node:assert/strict';
import test from 'node:test';
import { adapter, arms, cases, compute, render } from './n-cases.mjs';

const dev = cases('dev');
const confirm = cases('confirm');

test('N uses balanced languages, held-out domains and one-change contrast pairs', () => {
  for (const split of [dev, confirm]) {
    assert.equal(new Set(split.map(c => c.id)).size, 100);
    assert.equal(new Set(split.map(c => c.structure)).size, 13);
    const groups = Map.groupBy(split, c => c.lang);
    assert.equal(groups.size, 4);
    for (const group of groups.values()) {
      assert.equal(group.length, 25);
      for (const [key, pair] of Map.groupBy(group, c => c.structure)) {
        if (key === 'ambiguous') continue;
        const [left, right] = pair;
        assert.notEqual(left.gold.first, right.gold.first);
        if (key === 'payment-direction') {
          assert.deepEqual(left.store.X, right.store.X);
          assert.notEqual(left.question, right.question);
        } else {
          assert.equal(left.question, right.question);
          assert.deepEqual(left.oracle, right.oracle);
          const values = c => c.store.X.flatMap(r => Object.values(r));
          const other = values(right);
          assert.equal(values(left).filter((v, i) => v !== other[i]).length, 1);
        }
      }
    }
  }
  assert.ok(confirm.every(c => !dev.some(d => c.domain === d.domain)));
  assert.notDeepEqual(dev[0].oracle.fields, confirm[0].oracle.fields);
});

test('Ncalc uses receipts, withholds conflicts and never infers a confirmed value from an estimate', () => {
  for (const c of [...dev, ...confirm]) {
    assert.equal(compute(c.oracle, c.store.X) ?? '?', c.gold.first, c.id);
    assert.equal(compute(c.nextOracle, c.store.Y) ?? '?', c.gold.next);
    const resolved = render('N6', c.oracle, c.lang, c.store.X);
    const computed = render('Ncalc', c.oracle, c.lang, c.store.X);
    assert.equal(computed, resolved + (c.gold.first === '?' ? '' : '\n' + JSON.stringify({ computed: c.gold.first })));
  }
  const c = dev.find(c => c.structure === 'certainty' && c.gold.first === '?');
  assert.equal(compute(c.oracle, c.store.X.slice(0, -1)), undefined);
  assert.equal(render('N7', c.oracle, c.lang, c.store.X), 'For Hexa, the confirmed duration is unknown.');
});

test('N4 and N6 preserve aliases, N6 resolves ends, N7 only retains requested facts', () => {
  const c = dev.find(c => c.structure === 'payment-direction');
  const format = arm => render(arm, c.oracle, c.lang, c.store.X);
  assert.match(format('N4'), /For @4, the payer is @2\./);
  assert.match(format('N6'), /For @2, the name is Flint\./);
  assert.match(format('N6'), /For Lyra, the payer is Flint\./);
  assert.match(format('N6'), /For Lyra, the recipient is Bell\./);
  assert.equal(format('N7'), 'For Lyra, the payer is Flint.');
  const incomplete = c.store.X.filter(row => row.subject !== '@2');
  assert.equal(render('N6', c.oracle, c.lang, incomplete), undefined);
  assert.equal(compute(c.oracle, incomplete), undefined);
});

function receipt(sheet, study) {
  const args = { sheet };
  const name = 'readSheet';
  const value = study.tools[name].execute(args);
  return {
    read: { name, args, value, turn: sheet === 'X' ? 1 : 2 },
    input: [
      { type: 'function_call', call_id: sheet, name, arguments: JSON.stringify(args) },
      { type: 'function_call_output', call_id: sheet, output: JSON.stringify(value) },
    ],
  };
}

test('every N arm requires a matching read and isolates the second sheet', () => {
  const c = dev[0];
  for (const arm of arms) {
    const study = adapter(c, arm);
    assert.deepEqual(receipt('Y', study).read.value, { records: [] });
    const { read, input } = receipt('X', study);
    const body = { input };
    const untouched = structuredClone(body);
    assert.deepEqual(study.transform({ body, reads: [] }).body, untouched);
    assert.equal(
      study.transform({ body, reads: [read] }).body.input[1].output,
      render(arm, c.oracle, c.lang, c.store.X),
    );
    assert.deepEqual(body, untouched);
    assert.equal(study.grade({ status: 'completed', answers: ['1250'], reads: [], gold: c.gold }).success, false);
  }
});

test('Ncontinued charges a shared header on each request even when history is trimmed', () => {
  const c = dev[0];
  const study = adapter(c, 'Ncontinued');
  const x = receipt('X', study);
  assert.equal(study.reply({ turn: 1 }), c.next);
  const y = receipt('Y', study);
  const reads = [x.read, y.read];
  const format = input => study.transform({ body: { input }, reads }).body.input;
  const both = format([...x.input, ...y.input]);
  assert.deepEqual(both[1], format(x.input)[1]);
  assert.equal(format(y.input)[1].output, JSON.stringify(c.oracle.fields) + '\n' + both[3].output);
  assert.equal(study.grade({ status: 'completed', answers: ['1250', '850'], reads, gold: c.gold }).success, true);
  assert.equal(
    study.grade({ status: 'completed', answers: ['1250', '850'], reads: [x.read], gold: c.gold }).success,
    false,
  );
});

test('N schema costs retain interrupted attempts and count second turns only when started', async t => {
  const { continuation } = await import('./n-cases-report.mjs');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const path = mkdtempSync(join(tmpdir(), 'n-schema-'));
  t.after(() => rmSync(path, { recursive: true }));
  const usage = { inputTokens: 70, outputTokens: 4, cached: 0, reasoning: 0, llmCalls: 1, toolCalls: 1 };
  const row = { arm: 'Ncontinued', model: 'test', split: 'dev', status: 'error', turns: 1, ...usage };
  const result = continuation(
    [row, { ...row, firstSuccess: true, turns: 2, byTurn: [usage, { ...usage, inputTokens: 189 }] }],
    path,
  );
  assert.deepEqual(
    result.map(r => [r.started, r.completed, r.success, r.totalTokens]),
    [
      [2, 1, 1, 148],
      [1, 0, 0, 193],
    ],
  );
});
