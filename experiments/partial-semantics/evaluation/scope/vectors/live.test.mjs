import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { score, trials } from './live.mjs';

const jobs = [...trials()];

test('each question has four independent inputs, including full handoffs', () => {
  assert.equal(jobs.length, 72);
  for (let i = 0; i < jobs.length; i += 4) {
    const group = jobs.slice(i, i + 4);
    assert.equal(new Set(group.map(j => j.method)).size, 4);
    const full = group.find(j => j.method === 'full');
    for (const job of group) {
      const lines = job.prompt.split('\n');
      assert.deepEqual(JSON.parse(lines.pop()), job.records);
      assert.equal(lines.join('\n'), full.prompt.slice(0, full.prompt.lastIndexOf('\n')));
      if (!full.target.length) assert.deepEqual(job.records, full.records);
    }
  }
});

test('missing evidence is distinct from a missed visible fact or an unrelated claim', () => {
  const trial = { records: ['A', 'B', 'C'], target: ['A', 'B', 'D'] };
  assert.deepEqual(score(trial, ['A', 'C']), { exact: false, lost: ['D'], missed: ['B'], extra: ['C'] });
  const unknown = { records: ['A'], target: [] };
  assert.equal(score(unknown, undefined).exact, false);
  assert.equal(score(unknown, []).exact, true);
  assert.equal(score({ records: ['A'], target: ['A'] }, ['A', 'A']).exact, false);
});

test('the live log covers the frozen trials and can be rescored offline', () => {
  const log = readFileSync(new URL('luna.jsonl', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  const key = r => [r.panel, r.suite, r.id, r.method].join('/');
  const rows = new Map(log.map(r => [key(r), r]));
  assert.equal(log.length, jobs.length);
  for (const job of jobs) {
    const row = rows.get(key(job));
    assert.deepEqual(row.records, job.records);
    assert.deepEqual(row.target, job.target);
    if (!row.error) assert.deepEqual(JSON.parse(row.reply), row.answer);
    const { exact, lost, missed, extra } = row;
    assert.deepEqual({ exact, lost, missed, extra }, score(job, row.answer));
  }
});
