import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { audit, closure, cosine, summary } from './run.mjs';

const rows = [...audit()];
const extra = [...audit(true)];

test('all panels reproduce, including negative results and handoffs', () => {
  const file = new URL('results.json', import.meta.url);
  assert.deepEqual({ base: summary(), stress: summary(true) }, JSON.parse(readFileSync(file)));
  assert.equal(rows.length, 309);
  assert.equal(extra.length, 25);
  for (const suite of Object.keys(summary())) {
    const cases = rows.filter(r => r.suite === suite);
    assert.ok(cases.some(r => ['overclaim', 'fp', 'fn', 'wrong'].includes(r.outcome)));
    assert.ok(cases.some(r => ['correct', 'tp'].includes(r.outcome)));
  }
});

test('exchanging roles preserves untyped cosine and changes typed cosine', () => {
  const a = 'from=X to=Y';
  const b = 'to=X from=Y';
  assert.equal(cosine(a, b, false), 1);
  assert.equal(cosine(a, b, true), 0);
  assert.equal(cosine(a, 'to=Y from=X', true), 1);
  assert.equal(cosine(a, '', true), 0);
});

test('manual labels agree with structural controls on these fixtures', () => {
  for (const r of [...rows, ...extra]) {
    const projection = ['V3', 'V4'].includes(r.suite);
    if (r.method !== (projection ? 'directLinks' : 'direct')) continue;
    assert.equal(r.answer, r.expected, r.suite + '/' + r.id);
    assert.ok(!r.flip);
  }
});

test('top two cannot certify uniqueness or completeness', () => {
  const shortlist = r => r.method.startsWith('top2Checked');
  for (const r of rows.filter(shortlist)) assert.equal(r.answer, r.expected);
  const failed = extra.filter(shortlist);
  assert.equal(failed.length, 5);
  for (const r of failed) assert.notEqual(r.answer, r.expected);
  assert.equal(failed.find(r => r.suite === 'V1').outcome, 'overclaim');
});

test('dependencies can be transitive or cyclic and full fallback is charged', () => {
  assert.deepEqual(closure([0], [{ needs: [1] }, { needs: [2] }, { needs: [0] }]), [0, 1, 2]);
  for (const r of rows.filter(r => r.originalBytes)) {
    if (r.answer === '-') assert.equal(r.bytes, r.originalBytes);
    if (r.method === 'directLinks') assert.equal(r.lost, false);
  }
});

test('no increasing typed cosine cutoff separates V5 or V7', () => {
  for (const suite of ['V5', 'V7']) {
    const panel = rows.filter(r => r.suite === suite && r.method === 'typed80');
    const positive = panel.filter(r => r.expected).map(r => r.typedScore);
    const negative = panel.filter(r => !r.expected).map(r => r.typedScore);
    assert.ok(Math.min(...positive) < Math.max(...negative));
  }
});

test('a different revision and a reversed transfer survive exact deduplication', () => {
  for (const id of [3, 4]) {
    const r = rows.find(r => r.suite === 'V6' && r.id === id && r.method === 'direct');
    assert.equal(r.answer, false);
  }
});
