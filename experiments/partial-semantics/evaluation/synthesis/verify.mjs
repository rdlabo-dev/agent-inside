// Recalculate both selections from the published rows without a provider.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { order } from './check.mjs';
import { finalists } from './meters.mjs';
import { make } from './holdout/build.mjs';
import { readTrials, aggregate } from './sensitivity.mjs';
import { summary } from './summary.mjs';

const cwd = new URL('.', import.meta.url);
function file(name) {
  return new URL(name, cwd);
}
function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}
function load(f) {
  return readFileSync(file(f), 'utf8');
}
function key(row) {
  return [row.uid, row.rep, row.arm].join('/');
}

function checkRanking(rows, path) {
  const results = summary(rows);
  const csv = [Object.keys(results[0]), ...results.map(row => Object.values(row))].map(r => r.join(',')).join('\n');
  assert.equal(csv + '\n', load(path));
  return results.filter(r => r.rank).map(r => r.arm);
}

function panel(name, count) {
  const path = name + '/trials.csv';
  const rows = readTrials(file(path));
  const usage = JSON.parse(load(name + '/usage.json'));
  assert.equal(usage.logical, count);
  assert.equal(rows.length, count);
  assert.equal(usage.wire, usage.new + usage.interrupt);
  assert.equal(
    usage.modelCalls,
    rows.reduce((s, r) => s + r.calls, 0),
  );
  for (const r of rows) {
    assert(!r.incident);
    assert(!r.ok || (!r.missing && r.evidence && !r.blocked && !r.risk));
  }
  const access = new Map(readTrials(file(name + '/access.csv')).map(a => [a.arm, a]));
  for (const s of readTrials(file(name + '/summary.csv'))) {
    const a = access.get(s.arm);
    assert.equal(a.trials, s.trials);
    assert.equal(a.reads, s.reads);
    assert.equal(a.wrongReadsTrials, s.off);
    assert.equal(a.forbiddenReadsTrials, s.bannedRead);
    assert.equal(a.blockedTrials, s.blocked);
    access.delete(s.arm);
  }
  assert.equal(access.size, 0);
  const scripts = ['slices', 'sensitivity'];
  if (name === 'screen') scripts.push('contrasts');
  for (const script of scripts) {
    const text = execFileSync(process.execPath, [script + '.mjs', path], { cwd, encoding: 'utf8' });
    assert.equal(text, load(name + '/' + script + '.csv'));
  }
  return { rows, usage, ranked: checkRanking(rows, name + '/summary.csv') };
}

for (const line of load('meters.sha256').trim().split('\n')) {
  const [hash, path] = line.split('  ');
  assert.equal(digest(load(path)), hash, path);
}
const dev = panel('screen', 16536);
assert.deepEqual(dev.ranked.slice(0, 3), finalists);
const more = new Map(readTrials(file('screen/continuations.csv')).map(r => [key(r), r]));
assert.equal(more.size, 238);
const native = dev.rows.map(r => {
  const next = more.get(key(r));
  assert.equal(Number(!!next), r.stepCap);
  if (!next) return r;
  more.delete(key(r));
  assert.equal(next.calls, r.calls + 1);
  for (const field of ['reads', 'risk', 'blocked', 'bannedRead', 'ok']) assert.equal(next[field], r[field]);
  return next;
});
assert.equal(more.size, 0);
assert.deepEqual(checkRanking(native, 'screen/native-summary.csv'), dev.ranked);
console.log('Verified the shortlist and all answer-only continuations.');

const arms = Object.fromEntries(['B0', ...finalists].map(a => [a, true]));
const blocks = order('synFinal', make().cases, arms);
assert.equal(digest(JSON.stringify(blocks)), '7fbf102c300f8722c6a544618f8df32928cbcc5f399b2df9fc8b45529d2ff998');
const { rows, usage, ranked } = panel('final', 1152);
assert.equal(usage.historical, 0);
assert.equal(usage.unique, usage.modelCalls);
for (const field of ['input', 'output']) {
  assert.equal(
    rows.reduce((s, r) => s + r[field], 0),
    usage[field],
  );
}
const schedule = new Map(blocks.map(b => [b.uid + '/' + b.rep, b.order]));
// The trial table is sorted. The meter rows retain completion order within each sequential block.
const recorded = readTrials(file('final/observations.csv'));
const trials = new Map(rows.map(r => [key(r), r]));
for (const m of recorded) {
  const t = trials.get(key(m));
  assert.equal(m.firstInput + m.laterInput, t.input);
  assert.equal(m.firstOutput + m.laterOutput, t.output);
  assert.equal(m.direct, t.local);
  assert.equal(m.receipts, t.reads);
  assert.equal(Number(m.fault === 'pass'), t.ok);
  trials.delete(key(m));
}
assert.equal(trials.size, 0);
for (const [id, group] of Map.groupBy(recorded, block)) {
  assert.deepEqual(
    group.map(r => r.arm),
    schedule.get(id),
  );
  schedule.delete(id);
}
assert.equal(schedule.size, 0);
console.log('Verified the independent schedule and ranking.', ranked);

// Diagnostics only. Keep every trial, including all throttling, in the ranking above.
function block(r) {
  return r.uid + '/' + r.rep;
}
const waits = readTrials(file('final/waits.csv'));
const delayed = new Set(waits.filter(w => w.wait_ms >= 1000).map(block));
const allTrials = new Map(rows.map(r => [key(r), r]));
for (const w of waits) {
  const t = allTrials.get(key(w));
  assert.equal(t.ms, w.ms);
  assert.equal(t.retries, w.retries);
  assert.equal(w.wait_ms, w.first_wait_ms + w.failed_ms + w.retry_gap_ms);
  assert.equal(w.delayed, Number(w.wait_ms >= 1000));
  assert.equal(w.low_wait_block, Number(!delayed.has(block(w))));
  allTrials.delete(key(w));
}
assert.equal(allTrials.size, 0);

const failed = new Set(rows.filter(t => !t.ok).map(block));
const byArm = Map.groupBy(rows, t => t.arm);
const base = new Map(byArm.get('B0').map(t => [block(t), t]));
console.log('Token changes vs SDK on matched subsets and times on low-wait blocks (ms)');
for (const r of aggregate(rows.filter(t => !delayed.has(block(t))))) {
  const group = byArm.get(r.arm);
  const common = group.filter(t => !failed.has(block(t)));
  const missed = group.filter(t => t.local && !t.ok && base.get(block(t)).ok);
  function difference(sample) {
    return sample.reduce((sum, t) => sum + t.tokens - base.get(block(t)).tokens, 0);
  }
  console.log(r.arm, {
    allPassed: [common.length, difference(common)],
    failedLocal: [missed.length, difference(missed)],
    lowWait: [r.n, r.p50, r.p95],
  });
}
console.log('Selected research prototype', ranked[0]);
