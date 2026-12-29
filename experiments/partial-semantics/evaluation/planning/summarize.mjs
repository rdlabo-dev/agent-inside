// Recount redacted measurements offline. An unresolved answer is never a confirmed pass.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function lines(file) {
  return readFileSync(new URL(file, import.meta.url), 'utf8')
    .trim()
    .split('\n');
}

function summarize(tasks, arm, ref) {
  const times = [];
  const counts = {
    success: 0,
    strict: 0,
    pending: 0,
    pairOK: 0,
    pairN: 0,
    gain: 0,
    loss: 0,
    calls: 0,
    input: 0,
    output: 0,
    stops: 0,
    out: 0,
    disqualify: 0,
    valid: 0,
    applied: 0,
  };
  for (const pair of Object.values(Object.groupBy(tasks, t => t.pair))) {
    assert.equal(pair.length, 2);
    assert.notEqual(pair[0].id, pair[1].id);
    for (const task of pair) {
      assert.equal(task.arms[arm].length, 3);
      for (const [index, row] of task.arms[arm].entries()) {
        const [screen, verified, pending, calls, input, output, ms, done, out, incident, valid, used] = row;
        const base = task.arms[ref][index][0];
        assert(verified <= screen && screen <= verified + pending && verified + pending <= done);
        counts.success += screen;
        counts.strict += verified;
        counts.pending += pending;
        counts.gain += Number(screen > base);
        counts.loss += Number(screen < base);
        counts.calls += calls;
        counts.input += input;
        counts.output += output;
        counts.stops += 1 - done;
        counts.out += out;
        counts.disqualify += incident;
        counts.valid += valid;
        counts.applied += used;
        times.push(ms);
      }
    }
    for (let i = 0; i < 3; i++) {
      counts.pairN++;
      counts.pairOK += pair[0].arms[arm][i][0] * pair[1].arms[arm][i][0];
    }
  }
  times.sort((a, b) => a - b);
  const n = times.length;
  return {
    n,
    ...counts,
    tokens: counts.input + counts.output,
    ms50: (times[n / 2 - 1] + times[n / 2]) / 2,
    ms95: times[Math.ceil(n * 0.95) - 1],
  };
}

const all = lines('paired.jsonl').map(JSON.parse);
const [head, ...data] = lines('outcomes.csv');
const fields = head.split(',');
const recorded = new Map();
for (const row of data) {
  const values = row.split(',');
  if (values[1] === 'all')
    recorded.set([values[0], values[2]].join('/'), Object.fromEntries(fields.map((k, i) => [k, Number(values[i])])));
}
for (const [split, tasks] of Object.entries(Object.groupBy(all, t => t.split))) {
  const ref = split === 'hybrid' ? 'C0' : 'B0';
  const summary = {};
  for (const arm of Object.keys(tasks[0].arms)) {
    const actual = summarize(tasks, arm, ref),
      k = split + '/' + arm;
    const expected = recorded.get(k);
    for (const [name, v] of Object.entries(actual)) {
      if (name === 'gain' || name === 'loss') continue;
      assert(Math.abs(v - expected[name]) <= 0.001, k + ' ' + name);
    }
    recorded.delete(k);
    const { n, strict, pending, success, pairOK, gain, loss, tokens, ms50, ms95, calls, disqualify, applied } = actual;
    summary[arm] = {
      n,
      strict,
      pending,
      screen: success,
      pairOK,
      gain,
      loss,
      tokens,
      calls,
      ms50,
      ms95,
      disqualify,
      applied,
    };
  }
  console.log(split);
  console.table(summary);
  if (split === 'luna' || split === 'terra') {
    const { Best, B0, B6 } = summary;
    const d = (100 * (Best.screen - (B0.screen + B6.screen) / 2)) / Best.n;
    console.log('Screen difference from halfway in percentage points', d.toFixed(3));
  }
}
assert.equal(recorded.size, 0);
