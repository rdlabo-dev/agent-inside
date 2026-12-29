// Recompute paired outcomes and logical costs from redacted measurements, with no model calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const questions = readFileSync(new URL('paired.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);

function summarize(data, arm) {
  const byId = new Map(data.map(row => [row.id, row.arms[arm]]));
  assert.equal(byId.size, data.length);
  const times = [];
  const counts = {
    ok: 0,
    both: 0,
    gain: 0,
    loss: 0,
    scope: 0,
    extra: 0,
    stops: 0,
    noLLM: 0,
    calls: 0,
    input: 0,
    output: 0,
  };
  for (const { id, arms } of data) {
    const other = byId.get(id.slice(0, -1) + (id.endsWith('a') ? 'b' : 'a'));
    assert.equal(other.length, 3);
    for (const [i, [ok, calls, input, output, ms, scope, extra, stopped]] of arms[arm].entries()) {
      const base = arms.Base[i][0];
      counts.ok += ok;
      if (id.endsWith('a')) counts.both += ok * other[i][0];
      counts.gain += Number(ok > base);
      counts.loss += Number(ok < base);
      counts.scope += scope;
      counts.extra += extra;
      counts.stops += stopped;
      counts.noLLM += Number(calls === 0);
      counts.calls += calls;
      counts.input += input;
      counts.output += output;
      times.push(ms);
    }
  }
  times.sort((a, b) => a - b);
  const n = times.length;
  const total = counts.input + counts.output;
  return {
    arm,
    n,
    ...counts,
    total,
    perSuccess: Math.round(total / counts.ok),
    ms50: Number(((times[n / 2 - 1] + times[n / 2]) / 2).toFixed(4)),
    ms95: times[Math.ceil(0.95 * n) - 1],
  };
}

for (const [set, data] of Object.entries(Object.groupBy(questions, row => row.set))) {
  console.log(set);
  console.table(Object.keys(data[0].arms).map(arm => summarize(data, arm)));
}

const luna = questions.filter(row => row.set === 'luna');
const groups = Object.groupBy(luna, row => row.task);
console.log('Luna successes by task and cost of T4+F1c+C4');
console.table(
  Object.entries(groups).map(([task, data]) => {
    const rows = Object.keys(data[0].arms).map(arm => summarize(data, arm));
    const base = rows.find(r => r.arm === 'Base');
    const three = rows.find(r => r.arm === 'T4+F1c+C4');
    return {
      task,
      n: base.n,
      ...Object.fromEntries(rows.map(r => [r.arm, r.ok])),
      noLLM: three.noLLM,
      tokenChange: ((three.total / base.total - 1) * 100).toFixed(1) + '%',
    };
  }),
);
