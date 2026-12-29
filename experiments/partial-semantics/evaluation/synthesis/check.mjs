import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { development } from './development.mjs';
import { candidates } from './candidates.mjs';

function digest(x) {
  return createHash('sha256').update(x).digest('hex');
}
function hash(x) {
  return digest(JSON.stringify(x));
}
function source(f) {
  return readFileSync(new URL(f, import.meta.url));
}
function sorted(xs, seed) {
  return xs.toSorted((x, y) => hash([seed, x]).localeCompare(hash([seed, y])));
}

export function order(phase, tasks, arms) {
  return [1, 2, 3].flatMap(rep =>
    sorted(
      tasks.map(t => t.uid),
      ['research-606', phase, rep],
    ).map(uid => ({
      uid,
      rep,
      order: sorted(Object.keys(arms), ['balanced', phase, rep, uid]),
    })),
  );
}

if (import.meta.main) {
  for (const row of source('inputs.sha256').toString().trimEnd().split('\n')) {
    const [expected, file] = row.split('  ');
    assert.equal(digest(source(file)), expected, file);
  }
  const { cases, gold } = development();
  assert.equal(cases.length, 212);
  assert.equal(new Set(cases.map(t => t.uid)).size, cases.length);
  assert.equal(cases.filter(t => t.format === 'fixed').length, 172);
  for (const lang of ['en', 'ja']) assert.equal(cases.filter(t => t.lang === lang).length, 106);
  for (const pair of Map.groupBy(cases, t => t.pair).values()) {
    assert.equal(pair.length, 2);
    assert.equal(pair[0].lang, pair[1].lang);
    assert.equal(pair[0].format, pair[1].format);
  }
  assert.equal(
    digest(JSON.stringify(cases, null, 2) + '\n'),
    '3a5288df51daaedabb2b9d542f02f0583f8d3b76db350205109aa590348738f1',
  );
  assert.equal(
    digest(JSON.stringify(gold, null, 2) + '\n'),
    'ead5e7db73f7017cb84ab4519dbe27271f8b927b695f5545b61ad70d7554c49e',
  );
  assert.equal(
    hash(order('synDev', cases, candidates())),
    'eab738354321fe4feaffd967bb0fd32b33f1c31daeb8c9a11278b982556d8467',
  );
  console.log('Verified 212 questions, grading keys and 16,536 planned paths.');
}
