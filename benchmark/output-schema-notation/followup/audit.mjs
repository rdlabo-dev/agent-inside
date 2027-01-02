import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { plan, queue, render } from './design.mjs';
import { score } from '../turn.mjs';

for (const stage of process.argv.slice(2)) {
  const path = 'results/' + stage + '.jsonl';
  const rows = (existsSync(path) ? readFileSync(path) : gunzipSync(readFileSync(path + '.gz')))
    .toString()
    .trim()
    .split('\n')
    .map(JSON.parse);
  const jobs = new Map(queue(plan(stage)).map(j => [j.id, j]));
  const refs = new Map();
  for (const row of rows) {
    const job = jobs.get(row.id);
    assert(jobs.delete(row.id));
    const { task, desc, timing, arm } = job;
    assert.equal(row.success, score(task, row.calls, row.answer).success);
    for (const [i, s] of row.steps.entries()) {
      const executed = row.calls.some(c => c.step <= i);
      const form = (timing === 'P1' && i > 0) || (timing === 'P2' && !executed) ? 'None' : arm;
      assert.equal(s.form, form);
      assert.equal(s.model, job.model);
      const body = structuredClone(s.body);
      assert((s.cached ?? 0) <= s.input && (s.reasoning ?? 0) <= s.output);
      for (const t of body.tools ?? []) {
        const d = task.defs.find(x => x.name === t.name);
        const value = render(d, form, desc);
        assert.equal(t.description, d.description + (value ? '\nOutput: ' + value : ''));
        t.description = d.description;
      }
      if (form === 'None')
        assert(
          !body.input.some(m => ['system', 'developer'].includes(m.role) && m.content.includes('Read result schemas:')),
        );
      if (!i) {
        assert.equal(body.tools.length, task.defs.length);
        const key = job.key + job.model + job.fixed;
        if (refs.has(key)) assert.deepEqual(body, refs.get(key));
        refs.set(key, body);
      }
    }
  }
  console.log(stage, rows.length, 'verified', jobs.size, 'pending');
}
