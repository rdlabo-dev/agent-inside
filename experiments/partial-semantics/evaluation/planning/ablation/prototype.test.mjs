// Only the mask, decoder and summary use this package. The synthetic example
// demonstrates the precondition boundary without executing a tool or a model.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { all, bit, compile, mask, recipe, redact, release, targets } from './mask.mjs';
import { decode, render } from './decode.mjs';
import { classes, modes, smallest } from './search.mjs';
import { unpack } from './stats.mjs';

const tools = {
  readMeter: { input: { meter: ['string'] } },
  readInvoice: { input: { invoice: ['string'] } },
};
function source(name, key) {
  const parts = new Array(16).fill(null);
  parts[0] = 'lookup';
  parts[1] = [0];
  parts[2] = [name];
  parts[3] = ['A9'];
  parts[4] = { inputs: [[name, [[key, 0]]]] };
  parts[5] = { field: 'amount' };
  parts[15] = { format: 'scalar' };
  const parents = [];
  parents[2] = bit(2);
  parents[4] = mask([3, 4]);
  parents[5] = bit(3);
  const start = [1, 2, 3, 4, 5],
    calculate = [...start, 6];
  return compile({ parts, parents, start, evidence: start, calculate, finish: [...calculate, 16] });
}
const a = source('readMeter', 'meter'),
  b = source('readInvoice', 'invoice');
test('a field name can leak the selected operation', () => {
  const keep = all ^ bit(3);
  assert.deepEqual(redact(a, keep), redact(b, keep));
  assert.deepEqual(release(a, keep), {});
  assert.deepEqual(release(a, keep), release(b, keep));
  assert.notDeepEqual(redact(a, keep, true), redact(b, keep, true));
  assert.deepEqual(decode(release(a, keep, true).start, tools).s.sources, ['readMeter']);
  assert.deepEqual(decode(release(b, keep, true).start, tools).s.sources, ['readInvoice']);
  assert(!release(a, all ^ bit(2)).start);
});
test('missing format permits the initial stage only under partial or sequential gating', () => {
  const keep = all ^ bit(16);
  const released = release(a, keep);
  assert.deepEqual(decode(released.start, tools).s.direct, { readMeter: { meter: 'A9' } });
  assert(!released.finish);
  assert.deepEqual(release(a, keep, false, 'strict'), {});
  assert.deepEqual(release(a, keep, false, 'sequential'), released);
  const { format } = decode(release(a, all).finish, tools);
  assert.equal(render(format, { recorded: 0 }), '0');
  assert.equal(render(format, {}), undefined);
});
test('enumeration preserves incomparable minima without requiring monotonicity', () => {
  const found = smallest(
    [
      { id: 1, min: [3, 5] },
      { id: 2, min: [7, 12] },
      { id: 3, min: [1] },
    ],
    x => x !== 3,
  );
  assert.deepEqual(found, [3, 5, 12]);
});
test('the saved stage signatures cover every mask in every policy', () => {
  const evidence = JSON.parse(readFileSync(new URL('evidence.json', import.meta.url)));
  const { tasks, blocks, controls } = unpack(evidence);
  assert.equal(tasks.length, 400);
  assert.equal(new Set(tasks.map(t => t.uid)).size, tasks.length);
  for (const t of tasks) {
    const expected = new Set();
    for (const mode of modes) for (const c of classes(t.shape, mode)) expected.add(String(c.id));
    assert.deepEqual(new Set(Object.keys(t.routes)), expected);
    assert.deepEqual(t.routes[0][0], 0);
    const [flags, ok] = t.routes[recipe(t.shape)(all)];
    if (flags & 8) assert.equal(ok, 1);
  }
  assert.equal(controls.length, 600);
  assert.equal(new Set(controls.map(x => x.uid + '/' + x.rep)).size, 600);
  assert.equal(blocks.length * 2, 3744);
  for (const [key, rows] of Object.entries(Object.groupBy(blocks, x => x.target))) {
    assert(Object.hasOwn(targets, key));
    assert.equal(rows.length, key[0] === 'S' ? 72 : 120);
    for (const x of rows) {
      assert.deepEqual(x.empty, x.add);
      assert.equal(x.added.changed, 0);
      assert.equal(x.restored.gain, +(!x.remove.ok && x.full.ok));
      assert.equal(x.restored.loss, +(x.remove.ok && !x.full.ok));
      assert.equal(x.error == null, !x.wrong && !x.prefix);
    }
  }
});
