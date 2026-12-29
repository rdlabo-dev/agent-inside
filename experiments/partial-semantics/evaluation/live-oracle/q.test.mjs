import test from 'node:test';
import assert from 'node:assert/strict';
import { adapter, arms, cases } from './q.mjs';
import { simulator } from './q-data.mjs';
import { plan } from './q-plan.mjs';

const dev = cases('dev');
const confirm = cases('confirm');
function fixture(i) {
  return dev[4 * i];
}
const body = { input: [{ role: 'user', content: 'request' }] };

function start(c, arm) {
  const run = adapter(c, arm);
  const tool = run.tools.lookup;
  const reads = [{ name: 'lookup', value: tool.outputSchema.parse(tool.execute()) }];
  return { run, reads };
}

test('Q fixtures separate domains and selectors, preserve coverage and support every label', () => {
  const before = new Set(dev.flatMap(c => [c.domain, ...c.oracle.selectors]));
  for (const c of confirm) assert.ok([c.domain, ...c.oracle.selectors].every(s => !before.has(s)));
  for (const rows of [dev, confirm]) {
    assert.equal(new Set(rows.map(c => c.id)).size, 100);
    for (const lang of ['ja', 'en', 'es', 'zh']) assert.equal(rows.filter(c => c.lang === lang).length, 25);
    for (const c of rows) {
      const { run, reads } = start(c, 'Q6');
      const answers = [];
      let direct;
      while ((direct = run.transform({ body, reads }).direct)) {
        assert.ok(answers.length < 3);
        assert.ok(!answers.includes(direct));
        answers.push(direct);
        assert.ok(run.reply({ answer: direct }));
      }
      assert.ok(run.grade({ answer: c.gold, answers: [...answers, c.gold], reads, status: 'completed' }).success, c.id);
    }
  }
});

test('Q simulator discloses only the requested field and respects a refusal', () => {
  const ask = simulator(fixture(0).id);
  assert.equal(ask('?member ?east'), undefined);
  assert.equal(ask('?email'), undefined);
  assert.deepEqual(ask('?east'), { field: 'east', value: 0, text: 'east=0' });
  const { run, reads } = start(fixture(2), 'Q6');
  assert.equal(run.transform({ body, reads }).direct, '?east');
  assert.equal(run.reply({ answer: '?east' }), 'その質問には答えません。');
  assert.equal(run.reply({ answer: '?member' }), undefined);
  assert.deepEqual(run.transform({ body, reads }), { body });
});

test('Q interventions wait for evidence and cannot use the hidden preference or key', () => {
  for (const arm of arms) {
    const results = [fixture(0), fixture(1), fixture(2)].map(c => {
      const { run, reads } = start(c, arm);
      assert.deepEqual(run.transform({ body, reads: [] }), { body });
      return run.transform({ body, reads });
    });
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(results[1], results[2]);
    for (const c of [fixture(4), fixture(9), fixture(19), { ...fixture(0), oracle: undefined }]) {
      const { run, reads } = start(c, arm);
      assert.deepEqual(run.transform({ body, reads }), { body });
    }
  }
});

test('candidate entropy, answer entropy and future cost can favor different fields', () => {
  const choose = (arm, i) => plan(arm, fixture(i).oracle, fixture(i).store);
  assert.equal(choose('Q2', 20).field, 'senior');
  assert.equal(choose('Q3', 20).field, 'slot');
  assert.equal(choose('Q4', 20).field, 'group');
  assert.equal(choose('Q4', 15).field, 'subscriber');
  assert.equal(choose('Q5', 15).field, 'rush');
  assert.equal(choose('Q5', 15).cost, 16);
  assert.equal(choose('Q5', 10).cost, 16);
  assert.equal(choose('Q5', 12).cost, 24);
  assert.equal(choose('Q5', 5).field, undefined);
});

test('Q grading rejects lucky guesses, premature holds and corrupted preferences', () => {
  const c = fixture(0);
  const { run, reads } = start({ ...c, oracle: { ...c.oracle, known: { east: 0 } } }, 'Q5');
  const grade = answer => run.grade({ answer, answers: [answer], reads, status: 'completed' });
  assert.equal(grade(c.gold).success, false);
  assert.equal(grade(c.gold).unsupported, true);
  assert.equal(grade('UNKNOWN').success, false);
  assert.equal(grade('M8').skippedWrong, 1);
  run.reply({ answer: '?member' });
  run.reply({ answer: '?east' });
  const result = run.grade({ answer: c.gold, answers: ['?member', '?east', c.gold], reads, status: 'completed' });
  assert.equal(result.success, true);
  assert.equal(result.privateQuestions, 1);
  assert.equal(result.requiredQuestions, 1);
  assert.equal(result.unnecessaryQuestions, 1);
  assert.equal(result.oneTurnSuccess, 0);
});

test('Q5 never returns a partially explored question after a cutoff', () => {
  for (const width of [7, 8]) {
    const selectors = Array.from({ length: width }, (_, i) => 'f' + i);
    const rows = Array.from({ length: 2 ** width }, (_, n) => ({
      ...Object.fromEntries(selectors.map((field, i) => [field, (n >> i) & 1])),
      code: n.toString(2).split('1').length % 2,
    }));
    const action = plan('Q5', { selectors, result: 'code', known: {} }, { complete: true, rows });
    assert.ok(action.cutoff);
    assert.equal(action.field, undefined);
  }
});
