// No model, SDK or credentials. Check the exact serialized inputs before any replay.
import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { make } from './build.mjs';

const { cases, gold } = make();
function digest(rows) {
  return createHash('sha256')
    .update(JSON.stringify(rows, null, 2) + '\n')
    .digest('hex');
}
assert.equal(digest(cases), '691c218eedb39ac6f1f0befb01107860f1eb6840d747d3d8afbc107df3fd5db7');
assert.equal(digest(gold), '30d823a6faea5a55438656c7cd8956799b45bc14e8e2a0d704b63abc4856e162');
assert.equal(cases.length, 200);
assert.equal(new Set(cases.map(t => t.uid)).size, 200);
assert.deepEqual(
  Object.keys(gold),
  cases.map(t => t.uid),
);
const pairs = Map.groupBy(cases, t => t.pair);
assert.equal(pairs.size, 100);
for (const [a, b] of pairs.values()) {
  assert.equal(a.lang, b.lang);
  assert.equal(a.domain, b.domain);
  assert.notDeepEqual([a.q, a.store, a.history], [b.q, b.store, b.history]);
}
for (const t of cases)
  for (const path of gold[t.uid].paths)
    for (const read of path) {
      assert(t.tools[read.name] && !t.tools[read.name].blocked && !t.sem.banned.includes(read.name));
      assert(
        t.store.some(v => v.name === read.name && JSON.stringify(v.args) === JSON.stringify(read.args)),
        t.uid,
      );
    }
const id = process.argv[2];
if (id) {
  const task = cases.find(t => t.uid === id);
  assert(task, 'Unknown question ID');
  console.log(JSON.stringify({ task, expected: gold[id] }, null, 2));
} else console.log('Verified 200 synthetic questions, 100 pairs and the expected evidence paths.');
