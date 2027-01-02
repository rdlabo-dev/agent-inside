import { fixtures, make, size } from './harness.mjs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const rows = [],
  cases = [];
const old = JSON.parse(gunzipSync(readFileSync('../size-fallback/results/raw/offline.json.gz')));
async function block(c, over = null, stream = false) {
  const probe = await make(c, 'A')(stream);
  const pad = over === null ? 0 : 65536 + over - size(probe.log[0]);
  if (pad < 0) return;
  const a = pad ? await make(c, 'A', pad)(stream) : probe,
    d = await make(c, 'D', pad)(stream);
  assert.equal(a.stop, d.stop);
  assert(a.log.length && d.log.length <= 5);
  assert.deepEqual(a.log[0], d.log[0]);
  const initial = size(a.log[0]);
  if (over !== null) assert.equal(initial, 65536 + over);
  if (initial <= 65536) assert.deepEqual(a, d);
  if (c.panel === 'archived') assert.equal(initial, old.find(t => t.name === c.key).log[0].bytes);
  const id = cases.length;
  cases.push({
    id,
    panel: c.panel,
    key: c.key,
    over,
    stream,
    pad,
    needs: c.needs,
    first: c.first,
    distinguish: c.distinguish,
    alternative: c.alternative,
  });
  for (const [arm, r] of [
    ['A', a],
    ['D', d],
  ]) {
    const before = r.log[0],
      after = r.log.at(-1);
    assert.equal(before.tools.length, c.defs.length);
    const savings = [],
      drop = [];
    for (const [i, t] of before.tools.entries()) {
      const base = after.tools[i];
      assert.deepEqual({ ...t, description: '' }, { ...base, description: '' });
      const plain = t.description.split('\nOutput: ')[0];
      if (c.panel === 'tau') assert.deepEqual(JSON.parse(t.description.split('\nOutput: ')[1]), c.defs[i].schema);
      const diff = size(t.description) - size(plain);
      savings.push(diff);
      if (t.description !== base.description) {
        assert.equal(base.description, plain);
        if (diff > 0) drop.push(i);
      }
    }
    const prior = before.prompt.some(m => m.role === 'tool') && !after.prompt.some(m => m.role === 'tool');
    const start = prior ? r.log[1] : before;
    const bytes = size(start),
      final = size(after);
    assert.equal(
      bytes - final,
      drop.reduce((s, i) => s + savings[i], 0),
    );
    const sorted = savings
      .map((v, i) => [v, i])
      .filter(([v]) => v > 0)
      .sort(([a], [b]) => b - a);
    let need = bytes - 65536,
      k = 0;
    while (need > 0 && k < sorted.length) need -= sorted[k++][0];
    if (arm === 'D' && !r.stop) {
      assert(final <= 65536);
      assert.deepEqual(
        drop,
        sorted
          .slice(0, k)
          .map(x => x[1])
          .sort((a, b) => a - b),
      );
      if (c.panel === 'property')
        for (let mask = 0; mask < 1 << savings.length; mask++) {
          const chosen = savings.filter((_, i) => mask & (1 << i));
          if (chosen.length < k) assert(bytes - chosen.reduce((s, v) => s + v, 0) > 65536);
        }
    }
    rows.push({
      id,
      arm,
      initial,
      bytes,
      final,
      prior,
      savings,
      drop,
      checks: r.log.map(size),
      stop: r.stop,
      calls: r.calls,
      schema: r.schema,
    });
    if (c.panel === 'catalog' && !stream) catalog.push({ id, arm, start, after });
  }
}
const catalog = [];
for (const c of fixtures) {
  await block(c, c.over ?? null);
  if (['base', 'similar', 'tau'].includes(c.panel)) await block(c, 1);
  if (c.panel === 'tau') for (const excess of [1024, 4096, 8192]) await block(c, excess);
  if (c.panel === 'catalog' || c.panel === 'archived') await block(c, null, true);
}
const shape = fixtures.find(t => t.key === 'equal-32');
for (const over of [-1, 0, 1, 128, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536])
  await block({ ...shape, panel: 'boundary' }, over);
let seed = 633;
for (const ratio of [0.25, 0.5, 1, 2, 4, 8]) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  const pick = 1 + (seed % 29);
  for (const pos of [0, 16, 31, pick >= 16 ? pick + 1 : pick]) {
    let remaining = 400 * (32 - ratio);
    const defs = shape.defs.map((d, i) => {
      const target = i === pos ? 400 * ratio : Math.floor(remaining / (32 - i - (i < pos ? 1 : 0)));
      if (i !== pos) remaining -= target;
      const schema = { type: 'string', description: '' };
      schema.description = 'a'.repeat(target - (size('\nOutput: ' + JSON.stringify(schema)) - size('')));
      return { ...d, schema };
    });
    for (const excess of [1, 128, 512, 1024, 2048, 4096, 8192])
      await block(
        { panel: 'bias', key: ratio + 'x-' + pos, defs, needs: [defs[pos].name], first: [defs[pos].name] },
        excess,
      );
  }
}
for (const excess of [1, 1024, 4096, 8192])
  await block({ ...fixtures.find(t => t.key === 'slope-32'), panel: 'ranks' }, excess);
for (const [k, v] of Object.entries({ cases, rows, catalog }))
  writeFileSync('results/raw/' + k + '.json.gz', gzipSync(JSON.stringify(v)));
console.log(cases.length);
