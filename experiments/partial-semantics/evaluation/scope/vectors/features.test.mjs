import assert from 'node:assert/strict';
import test from 'node:test';
import { featureLoss, ordering, summary } from './features.mjs';
import { cases } from './run.mjs';

const source = [...cases(), ...cases(true)].filter(row => !['V3', 'V4'].includes(row.suite));
const edits = [...featureLoss()];

function key(r) {
  return [r.panel, r.suite, r.id].join('/');
}

test('each edit hides one annotation without relabeling the original decision', () => {
  const grouped = Map.groupBy(edits, key);
  assert.equal(grouped.size, source.length);
  for (const row of source) {
    const { items, fields: _fields, ...strings } = row.input;
    const count = [...Object.values(strings), ...(items ?? [])].flatMap(s => s.split(' ').filter(Boolean)).length;
    const variants = grouped.get(key(row));
    assert.equal(variants.length, count);
    assert.equal(new Set(variants.map(r => JSON.stringify(r.input))).size, count);
    for (const { side, input, index, atom, expected } of variants) {
      assert.equal(expected, row.expected);
      const erase = text =>
        text
          .split(' ')
          .filter(s => s !== atom)
          .join(' ');
      const changed = side === 'items' ? items.with(index, erase(items[index])) : erase(strings[side]);
      assert.deepEqual(input, { ...row.input, [side]: changed });
    }
  }
});

test('identical observations can mean different things after an extraction error', () => {
  for (const [suite, id, atom, other] of [
    ['V6', 8, 'status=pending', 1],
    ['V7', 1, 'B.currency=USD', 6],
  ]) {
    const edited = edits.find(r => r.suite === suite && r.id === id && r.side === 'right' && r.atom === atom);
    const intact = source.find(r => r.suite === suite && r.id === other);
    assert.deepEqual(edited.input, intact.input);
    assert.notEqual(edited.expected, intact.expected);
  }
});

test('checking may stop at a second compatible candidate but never at the first', () => {
  const catalogs = source.filter(r => r.input.items);
  const rows = [...ordering()];
  assert.equal(rows.length, 4 * catalogs.length);
  for (const row of rows) {
    const { input, expected } = catalogs.find(r => key(r) === key(row));
    const compatible = i => input.query.split(' ').every(s => input.items[i].split(' ').includes(s));
    assert.equal(row.answer, expected);
    assert.deepEqual(
      row.order.toSorted((a, b) => a - b),
      [...input.items.keys()],
    );
    assert.ok(row.order.slice(0, row.checks - 1).filter(compatible).length < 2);
    if (row.checks < input.items.length) assert.equal(row.order.slice(0, row.checks).filter(compatible).length, 2);
  }
});

test('paired wins never conceal a loss or change the denominator', () => {
  for (const sides of Object.values(summary().loss)) {
    for (const group of Object.values(sides)) {
      for (const row of Object.values(group)) {
        assert.equal(row.n, group.direct.n);
        assert.equal(row.exact - group.direct.exact, row.wins - row.losses);
      }
    }
  }
});
