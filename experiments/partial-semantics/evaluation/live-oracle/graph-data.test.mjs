import assert from 'node:assert/strict';
import test from 'node:test';
import { cases, compute, grade, relevant } from './graph-data.mjs';
import { adapter, arms } from './graph-data-sdk.mjs';

test('balanced splits retain 15 structures and ten single-value contrasts per language', () => {
  const ids = new Set();
  for (const split of ['dev', 'confirm']) {
    const rows = cases(split);
    assert.equal(rows.length, 100);
    for (const lang of ['en', 'ja', 'es', 'zh']) {
      const subset = rows.filter(r => r.lang === lang);
      assert.equal(subset.length, 25);
      const groups = Object.values(Object.groupBy(subset, r => r.structure));
      assert.equal(groups.length, 15);
      assert.equal(groups.filter(group => group.length === 2).length, 10);
      for (const [first, second] of groups) {
        if (!second) continue;
        assert.equal(first.question, second.question);
        assert.deepEqual(first.oracle, second.oracle);
        const a = first.store.triples.flat();
        const b = second.store.triples.flat();
        assert.equal(a.filter((v, i) => v !== b[i]).length, 1);
        assert.notEqual(first.gold, second.gold);
      }
    }
    for (const { id, store, oracle, gold, question } of rows) {
      assert.ok(!ids.has(id));
      ids.add(id);
      assert.ok(!question.includes('undefined'));
      assert.equal(compute({ oracle, store }), gold);
      const triples = relevant(oracle, store).map(i => store.triples[i]);
      assert.equal(compute({ oracle, store: { triples } }), gold);
      assert.equal(compute({ oracle, store: { triples: [] } }), 'U');
    }
  }
});

test('strict T/F/U grading distinguishes unjustified certainty, invalid replies and deferrals', () => {
  const c = cases('dev').find(r => r.structure === 'contradiction');
  assert.equal(grade(c, ' U\n').success, true);
  assert.equal(grade(c, 'T').unsupported, true);
  assert.equal(grade(c, 'U?').invalid, true);
  assert.equal(grade(cases('dev')[0], 'U').success, false);
});

test('G7 reads before rendering and requires evidence for a matching label', () => {
  const c = cases('dev')[0];
  for (const arm of arms) {
    let accessed = false;
    const study = adapter(
      {
        ...c,
        get store() {
          accessed = true;
          return c.store;
        },
      },
      arm,
    );
    assert.equal(accessed, false);
    const args = { answer: c.gold, status: 'completed', reads: [] };
    assert.equal(study.grade(args).success, false);
    assert.equal(study.grade(args).unsupported, true);
    const tool = study.tools.readFacts;
    const value = tool.outputSchema.parse(tool.execute());
    assert.equal(accessed, true);
    assert.match(value.records, /Luna/);
    args.reads.push({ name: 'readFacts', value });
    assert.equal(study.grade(args).success, true);
    assert.equal(study.grade({ ...args, status: 'error' }).success, false);
  }
});
