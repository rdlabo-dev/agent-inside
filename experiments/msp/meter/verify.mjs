// Verify counters against the unaggregated observations and the frozen
// plan. This only reads local files. Latencies refer to the final call.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = f => readFileSync('dist/' + f, 'utf8');
const load = f => JSON.parse(read(f + '.json'));
const sha = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key = ({ id, rep, hash }) => [id, hash, rep].join('/');
function check(prefix) {
  const input = load(prefix + 'inputs'),
    plan = load(prefix + 'plan'),
    manifest = load(prefix + 'plan-summary'),
    result = load(prefix + 'live');
  assert.equal(sha(plan), manifest.sha);
  assert.equal(sha(input), result.fixture);
  const lines = read(prefix + 'live.jsonl')
    .trim()
    .split('\n')
    .map(s => JSON.parse(s));
  const expected = plan.plan.flatMap(job => job.seq.map(({ hash }) => key({ ...job, hash })));
  assert.equal(new Set(expected).size, manifest.requests);
  assert.deepEqual(expected.sort(), lines.map(key).sort());
  for (const [hash, payload] of Object.entries(plan.requests)) {
    assert.equal(sha(payload), hash);
    assert(payload.model === 'gpt-6-luna' && !payload.tools?.length && !payload.store);
  }
  const rows = new Map(input.map(row => [row.id, row])),
    groups = {};
  const pairs = new Map();
  for (const row of result.raw) {
    const { id, group, method } = row;
    const job = plan.plan.find(q => q.id === id);
    if (!job) continue;
    const item = job.seq.find(a => a.methods.includes(method));
    if (!item) continue;
    assert.equal(row.hash, item.hash);
    const x = rows.get(id);
    const answerable = !['不明', 'unknown'].includes(x.gold.answer);
    const groupResults = (groups[group] ??= {});
    const stats = (groupResults[method] ??= {
      questions: 0,
      answeredCorrectly: 0,
      answerable: 0,
      abstainedCorrectly: 0,
      unanswerable: 0,
      stability: 0,
    });
    stats.questions++;
    assert.equal(row.observations.length, 2);
    const replies = row.observations.map(o => lines.find(l => key(l) === key(o)).reply);
    stats.stability += Number(replies[0] === replies[1]);
    if (group !== 'price') {
      stats[answerable ? 'answerable' : 'unanswerable'] += 2;
      stats[answerable ? 'answeredCorrectly' : 'abstainedCorrectly'] += row.observations.filter(o => o.ok).length;
    }
    for (const { base, candidate } of row.pairs) {
      pairs.set(key(candidate), candidate.input - base.input - row.delta);
    }
  }
  const sum = k => lines.reduce((s, x) => s + x[k], 0);
  const matches = [...pairs.values()].filter(n => n === 0).length;
  const total = {
    requests: lines.length,
    completed: lines.filter(x => x.status === 'completed').length,
    input: sum('input'),
    output: sum('output'),
    cached: sum('cached'),
    uniqueDifferences: pairs.size,
    exactDifferences: matches,
  };
  console.log(JSON.stringify({ plan: manifest.sha, total, groups }, null, 2));
}
check(process.argv.includes('--equation') ? 'equation-' : '');
