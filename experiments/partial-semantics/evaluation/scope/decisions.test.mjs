import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { audit, summarize } from './decisions.mjs';

const rows = [...audit()];
function select(suite, method) {
  return rows.filter(r => r.suite === suite && r.method === method);
}

test('the report reproduces all eight experiments', () => {
  const report = JSON.parse(readFileSync(new URL('decisions.json', import.meta.url), 'utf8'));
  assert.deepEqual(summarize(), report);
  assert.equal(Object.keys(report).length, 8);
  for (const [suite, method] of Object.entries({
    focus: 'scoped',
    roles: 'directed',
    premise: 'linked',
    ellipsis: 'unique',
    discourse: 'scoped',
  })) {
    const cases = select(suite, method);
    assert.ok(cases.some(r => r.outcome === 'correctHold'));
    assert.ok(cases.some(r => r.outcome === 'correct'));
    for (const r of cases) assert.equal(r.answer, r.gold, JSON.stringify(r.input));
  }
});

test('scope, stale receipts, topic switches and rejected frames change decisions', () => {
  const mixed = select('focus', 'scoped').filter(r => r.input.states === '10?');
  assert.deepEqual(
    mixed.map(r => r.answer),
    ['T', 'F', null],
  );
  const stale = select('premise', 'linked').find(r => r.input.revision === 1);
  assert.equal(stale.answer, 'reason unknown');
  const reset = select('discourse', 'scoped').find(r => r.input.trace === '+A ! +B @A');
  assert.equal(reset.answer, null);
  const rejected = select('ellipsis', 'unique').find(r => r.input.candidates[1]?.[3] === 'rejected');
  assert.equal(rejected.answer, 'availability/A/2/tomorrow');
  for (const r of select('ellipsis', 'unique')) {
    if (r.input.candidates.some(([op]) => op === 'book')) assert.equal(r.answer, null);
  }
});

test('descriptions actually identify the target using disclosed fields alone', () => {
  for (const r of select('references', 'shortest')) {
    if (r.gold === null) {
      assert.equal(r.text, null);
      continue;
    }
    const labels = r.input.rows.map(([city, gate, name]) => ({ city, gate, name }));
    const pairs = [...r.text.matchAll(/(city|gate|name)=(.*?)(?= (?:city|gate|name)=|$)/gu)];
    const found = labels.flatMap((label, i) => (pairs.every(([, k, v]) => label[k] === v) ? [i] : []));
    assert.deepEqual(found, [r.gold]);
  }
});

test('a question path must certify its answer without seeing unasked preferences', () => {
  for (const r of rows.filter(r => r.suite === 'questions')) {
    const { answers, world } = r.input;
    assert.equal(r.asked.length, new Set(r.asked).size);
    const mask = r.asked.reduce((m, bit) => m | bit, 0);
    const possible = new Set(answers.filter((_, i) => ((i ^ world) & mask) === 0));
    if (r.answer === null) assert.equal(possible.size, 2);
    else assert.deepEqual([...possible], [r.answer]);
  }
  for (const method of ['fixed', 'gain', 'optimal']) {
    assert.equal(select('questions', method).filter(r => r.answer === r.gold).length, 2048);
  }
  const parity = select('questions', 'positive').find(r => r.id === 90 * 8 + 1);
  assert.deepEqual(parity.asked, []);
  assert.equal(parity.answer, null);
});

test('the shortest phrases collapse dates or evidence in every language', () => {
  for (const method of ['json', 'tuple', 'labeled', 'bare', 'dated', 'qualified']) {
    const cases = select('renderings', method);
    assert.equal(cases.length, 64);
    for (const r of cases) {
      assert.equal(r.matches, { bare: 4, dated: 2 }[method] ?? 1);
      assert.equal(Buffer.byteLength(r.text), r.bytes);
    }
  }
});
