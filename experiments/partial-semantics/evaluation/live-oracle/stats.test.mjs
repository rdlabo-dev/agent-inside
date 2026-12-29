import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { intervals, report } from './stats.mjs';

const arm = {
  model: 'test',
  split: 'dev',
  panel: 'G4',
  baseline: 'A',
  arm: 'B',
  caseId: '1',
  rep: 1,
  lang: 'ja',
  domain: 'room,seat',
  task: 'binding',
  structure: 'alias',
  success: true,
  hold: false,
  expectedHold: false,
  unsupported: false,
  answer: 'T',
  inputTokens: 95,
  outputTokens: 10,
  llmCalls: 1,
  toolCalls: 0,
  ms: 30,
};
const control = { ...arm, arm: 'A', inputTokens: 100, outputTokens: 5, success: false, answer: 'U', hold: true };

test('repeats and translations do not increase the number or weight of structures', () => {
  const repeated = [1, 2, 3].map(rep => [
    { ...arm, rep },
    { ...control, rep },
  ]);
  const translated = [
    { ...arm, caseId: '2', lang: 'es' },
    { ...control, caseId: '2', lang: 'es' },
  ];
  assert.equal(intervals([...repeated, translated]).clusterPPLo, null);
  const loss = [
    { ...control, caseId: '3', structure: 'direct' },
    { ...arm, caseId: '3', structure: 'direct' },
  ];
  const result = intervals([...repeated, translated, loss]);
  assert.equal(result.clusters, 2);
  assert.equal(result.clusterPP, 0);
  assert.equal(result.clusterPPLo, -100);
  assert.equal(result.clusterPPHi, 100);
  assert.equal(result.clusterTokens, 0);
  assert.deepEqual(result, intervals([loss, ...repeated, translated]));
});

test('unpaired observations incur costs without becoming discordant pairs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oracle-report-'));
  try {
    const rows = [
      { ...arm, metrics: { privateQuestions: 0 } },
      control,
      { ...control, rep: 2, success: true, hold: false, answer: 'T' },
      { ...arm, rep: 2, success: false, inputTokens: 94, answer: 'F', metrics: { privateQuestions: 1 } },
      { ...arm, rep: 3, success: false, ms: 200, hold: true },
      { ...control, caseId: '2' },
    ];
    const { arms, paired, metrics, breakdown } = report(rows, dir);
    const [all, close] = paired;
    assert.equal(arms[0].tokensPerSuccess, 314);
    assert.equal(arms[0].ms95, 200);
    assert.equal(arms[0].excessiveHolds, 1);
    assert.equal(arms[0].cached, null);
    assert.equal(all.pairs, 2);
    assert.equal(all.missingControl, 1);
    assert.equal(all.missingArm, 1);
    assert.equal(all.gain, 1);
    assert.equal(all.loss, 1);
    assert.equal(all.changedPct, 100);
    assert.equal(all.totalDelta, -1);
    assert.equal(close.pairs, 1);
    assert.equal(close.totalDelta, 0);
    assert.equal(metrics[0].mean, 0.5);
    assert.equal(breakdown.length, 8);
    assert.match(readFileSync(join(dir, 'breakdown.csv'), 'utf8'), /"room,seat"/u);
    assert.throws(() => report([arm, arm], dir), /duplicate trial/u);
    assert.throws(() => report([arm, { ...control, lang: 'en' }], dir), /pair mismatch/u);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
