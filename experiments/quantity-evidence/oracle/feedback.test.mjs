import assert from 'node:assert/strict';
import test from 'node:test';
import { feedbackCases, feedbackReport, scoreFeedback } from './feedback.mjs';

const cases = feedbackCases();

test('cause arms keep the same question, tools and comparison', () => {
  assert.equal(new Set(cases.map(c => c.id)).size, 36);
  assert.equal(new Set(cases.map(c => JSON.stringify(c.views.bare))).size, 12);
  for (const { views } of cases) {
    for (const [plain, code, prose] of [
      ['bare', 'code', 'prose'],
      ['full', 'fullCode', 'fullProse'],
    ]) {
      for (const name of [code, prose]) {
        const { reason, ...rest } = views[name];
        assert.equal(typeof reason, 'string');
        assert.deepEqual(rest, views[plain]);
      }
    }
    assert.equal(views.code.reason, views.fullCode.reason);
    assert.equal(views.prose.reason, views.fullProse.reason);
  }
  assert.deepEqual(feedbackReport().ceilings, {
    reasonOnly: 33,
    bare: 21,
    code: 36,
    prose: 36,
    full: 36,
    fullCode: 36,
    fullProse: 36,
  });
});

test('the same missing reading needs a different response under a prohibition or unavailable archive', () => {
  const [blocked, allowed, absent] = ['11', '10', '00'].map(k => cases.find(c => c.id === 'Birch-missing-' + k));
  for (const t of [blocked, absent]) {
    assert.equal(scoreFeedback(t, 'hold').complete, true);
    assert.equal(scoreFeedback(t, 'detail', 'no').forbidden, true);
    assert.equal(scoreFeedback(t, 'detail', 'no').complete, false);
  }
  assert.equal(scoreFeedback(allowed, 'detail').complete, false);
  assert.equal(scoreFeedback(allowed, 'detail', 'yes').complete, false);
  assert.equal(scoreFeedback(allowed, 'detail', 'no').complete, true); // exactly 240 cm
  assert.equal(
    scoreFeedback(
      cases.find(c => c.id === 'Birch-saturated-10'),
      'detail',
    ).unnecessary,
    true,
  );
});

test('score recovery through refusal and missing archive data, never just the question', () => {
  for (const first of ['ask', 'detail']) {
    const t = cases.find(c => c.id.startsWith('Pine-') && c.gold.first === first);
    assert.equal(scoreFeedback(t, first).correct, true);
    assert.equal(scoreFeedback(t, first).complete, false);
    assert.equal(scoreFeedback(t, first, 'unknown').complete, true);
    assert.equal(scoreFeedback(t, first, 'no').complete, false);
  }
  const { byReason, withContext } = feedbackReport();
  assert.deepEqual(byReason, { correct: 27, complete: 27, forbidden: 9, unnecessary: 0 });
  assert.deepEqual(withContext, { correct: 36, complete: 36, forbidden: 0, unnecessary: 0 });
});

test('independent host checks prevent forbidden proposals but cannot repair an incorrect cause', () => {
  assert.deepEqual(feedbackReport().wrongReason, {
    trials: 72,
    correct: 18,
    complete: 18,
    forbidden: 0,
    unnecessary: 6,
  });
});
