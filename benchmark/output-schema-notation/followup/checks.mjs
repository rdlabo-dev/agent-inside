import { run } from './agent.mjs';
import { plan, queue, render } from './design.mjs';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { format } from '../format.mjs';
const seen = new Set(),
  costs = [];
for (const row of plan('main')) {
  for (const d of row.task.defs) {
    if (row.desc === 1 && ['A', 'B', 'C', 'E', 'D'].includes(row.a))
      assert.equal(render(d, row.a), format(d.root, row.a));
    assert.deepEqual(JSON.parse(render(d, 'G')), JSON.parse(render(d, 'Current')));
    assert.equal(render(d, 'Current'), render(d, 'F'));
    const docs = a =>
      render(d, a, row.desc)
        .split('\n')
        .map(x => x.split(' // ')[1])
        .filter(Boolean)
        .sort();
    for (const arm of 'ABHCIJKED') assert.deepEqual(docs(arm), docs('E'));
  }
  if (!seen.has(row.key)) {
    seen.add(row.key);
    for (const arm of ['Current', 'F']) {
      const job = { ...row, arm, desc: 1, timing: 'P3', fixed: false };
      await assert.rejects(
        run(job, async body => {
          assert.equal(body.tools.length, row.task.defs.length);
          throw Error('offline');
        }),
        /^Error: offline$/,
      );
    }
  }
}
for (const stage of ['pilot', 'main', 'repeat']) {
  const rows = plan(stage);
  const unique = queue(rows);
  console.log(stage, rows.length, unique.length);
  for (const j of unique) costs.push([stage, j.id, j.task.defs.map(d => render(d, j.arm, j.desc))]);
}
await assert.rejects(
  run(plan('pilot').at(-1), async body => {
    assert(body.input.some(m => m.type === 'function_call_output'));
    throw Error('offline');
  }),
  /^Error: offline$/,
);
writeFileSync('results/offline.json', JSON.stringify(costs));
