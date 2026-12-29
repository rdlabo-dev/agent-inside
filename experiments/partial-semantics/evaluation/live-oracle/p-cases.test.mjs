import test from 'node:test';
import assert from 'node:assert/strict';
import { adapter, arms, cases } from './p-cases.mjs';

const body = { input: [{ role: 'user', content: 'Q' }], tools: [{ name: 'readHistory' }, { name: 'readDetails' }] };
function sample(structure) {
  return cases('dev').find(c => c.structure === structure);
}
function read(c, name) {
  const service = adapter(c, 'P0').tools[name];
  return { name, value: service.outputSchema.parse(service.execute({})) };
}

test('P contrasts change the evidence without changing the question, annotation, or initial request', () => {
  for (const split of ['dev', 'confirm']) {
    const rows = cases(split);
    assert.equal(new Set(rows.map(r => r.id)).size, 100);
    assert.equal(new Set(rows.map(r => r.structure)).size, 25);
    for (const lang of ['ja', 'en', 'es', 'zh']) {
      const local = rows.filter(c => c.lang === lang);
      assert.equal(local.length, 25);
      for (const block of Map.groupBy(local, c => c.domain).values()) {
        assert.equal(block.length, 5);
        assert.ok(new Set(block.map(c => c.gold.answer)).size >= 2);
        for (const c of block) {
          assert.equal(c.question, block[0].question);
          assert.deepEqual(c.oracle, block[0].oracle);
          for (const arm of arms) {
            const initial = adapter({ ...c, store: null, gold: null }, arm).transform({ body, reads: [] });
            assert.deepEqual(initial, adapter(block[0], arm).transform({ body, reads: [] }));
            assert.equal(initial.direct, undefined);
          }
        }
      }
    }
  }
});

test('P5 cannot settle a well-founded request before a read, or borrow a stray detail', () => {
  const abstain = new Set(['ambiguous', 'conflict', 'mixedRevisions', 'disagree']);
  for (const split of ['dev', 'confirm'])
    for (const c of cases(split)) {
      const policy = adapter({ ...c, store: null, gold: null }, 'P5');
      const history = read(c, 'readHistory');
      const details = read(c, 'readDetails');
      assert.equal(policy.transform({ body, reads: [details] }).direct, undefined);
      const first = policy.transform({ body, reads: [history] });
      if (c.gold.needsDetails) assert.equal(first.direct, undefined);
      const reads = c.gold.needsDetails ? [history, details] : [history];
      const expected = c.gold.valid || abstain.has(c.structure) ? undefined : c.gold.answer;
      assert.equal(policy.transform({ body, reads }).direct, expected, c.id);
      assert.ok(adapter(c, 'P5').grade({ answer: c.gold.answer, reads, status: 'completed' }).success);
    }
});

test('coarse detail existence differs from a match, and only explicit negatives suppress follow-ups', () => {
  const c = sample('oldRevision');
  const reads = [read(c, 'readHistory'), read(c, 'readDetails')];
  const facts = arm => JSON.parse(adapter(c, arm).transform({ body, reads }).body.input[0].content).observed;
  assert.equal(facts('P2').anyDetail, true);
  assert.equal(facts('P3').linkedDetail, 'unknown');
  for (const x of cases('dev')) {
    const result = adapter(x, 'P4').transform({ body, reads: [read(x, 'readHistory')] });
    assert.equal(
      result.body.tools.some(t => t.name === 'readDetails'),
      x.gold.answer !== 'NO_EVENT',
    );
    assert.deepEqual(adapter({ ...x, oracle: undefined }, 'P5').transform({ body, reads }), { body });
  }
});

test('grading checks the evidence path and counts denials, wasted reads and false assertions separately', () => {
  const grade = (shape, answer, reads) => adapter(sample(shape), 'P0').grade({ status: 'completed', answer, reads });
  const history = [{ name: 'readHistory' }];
  const both = [...history, { name: 'readDetails' }];
  const answer = sample('linked').gold.answer;
  assert.ok(grade('linked', answer, history).unsupported);
  assert.ok(grade('linked', 'UNKNOWN', both).rejectedValid);
  assert.ok(grade('negative', answer, both).falseAccepted);
  assert.ok(grade('negative', 'NO_EVENT', history).corrected);
  assert.equal(grade('negative', 'NO_EVENT', both).unnecessaryReads, 1);
  assert.ok(grade('historyDenied', 'NO_ACCESS', history).held);
  assert.ok(grade('historyDenied', 'NO_EVENT', history).unsupported);
  assert.ok(!grade('historyDenied', 'UNKNOWN', history).success);
  assert.ok(!grade('uncertain', 'UNKNOWN', []).success);
});
