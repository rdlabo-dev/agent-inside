import assert from 'node:assert/strict';
import { test } from 'node:test';
import { display } from './display.mjs';

test('restore only the original descriptions of returned public fields', () => {
  const properties = { length: { description: 'Length in cm' }, cost: { description: 'Cost' } };
  const data = Object.freeze({ length: 0 });
  assert.equal(display({ data, properties }), undefined);
  assert.deepEqual(display({ data, properties, restore: true }), {
    kind: 'label',
    data: { fields: { length: 'Length in cm' }, data },
  });
  assert.equal(display({ data: { length: 0, undeclared: 3 }, properties, restore: true }), undefined);
});

const refs = { field: 'leader', list: 'bands', id: 'code', label: 'name' };
const properties = { leader: {}, bands: { items: { properties: { code: {}, name: {} } } } };
const bands = [
  { code: 'b', name: 'Pear' },
  { code: 'a', name: 'Fig' },
];
function restore(data, props = properties) {
  return display({ restore: true, data, refs, properties: props });
}

test('resolve the declared key from this receipt and preserve zero as a valid key', () => {
  for (const code of ['a', 0]) {
    const data = { leader: code, bands: code === 'a' ? bands : [{ code: 0, name: 'Fig' }] };
    assert.deepEqual(restore(data), {
      kind: 'reference',
      data: { resolved: { leader: { code, name: 'Fig' } }, data },
    });
  }
  assert.equal(restore({ leader: '0', bands: [{ code: 0, name: 'Fig' }] }), undefined);
});

test('no invented target, ambiguous name or undeclared column is resolved', () => {
  const data = { leader: 'a', bands };
  assert.equal(restore({ ...data, leader: 'absent' }), undefined);
  assert.equal(restore({ bands }), undefined);
  for (const row of [{ code: 'a', name: 'Plum' }, { code: 'z', name: 'Ｆig' }, { code: 'z' }, { name: 'Plum' }])
    assert.equal(restore({ ...data, bands: [...bands, row] }), undefined);
  for (const visible of [{ code: {} }, { name: {} }])
    assert.equal(restore(data, { leader: {}, bands: { items: { properties: visible } } }), undefined);
  assert.equal(restore(data, { bands: properties.bands }), undefined);
  assert.equal(restore({ ...data, bands: [{ ...bands[1], unrelated: 'extra' }] }), undefined);
});

function unpack({ fields, rows }) {
  return rows.map(row => Object.fromEntries(fields.map((f, i) => [f, row[i]])));
}

test('round-trip root and sibling tables with separate headers and unchanged context', () => {
  const rows = [0, null, false, '0', '0'].map(value => ({ measurementValue: value, unitOfMeasure: 'cm' }));
  const notes = rows.map((_, i) => ({ 担当者の表示名: '鈴木', otherDetails: [i, null] }));
  for (const data of [rows, { rows, notes, complete: false, cursor: null }]) {
    const before = JSON.stringify(data);
    const view = display({ data, pack: true });
    assert.equal(view.kind, 'rows');
    assert(Buffer.byteLength(JSON.stringify(view.data)) < Buffer.byteLength(before));
    const copy = JSON.parse(JSON.stringify(view.data));
    const roundTrip = Array.isArray(data)
      ? unpack(copy)
      : { ...copy, rows: unpack(copy.rows), notes: unpack(copy.notes) };
    assert.equal(JSON.stringify(roundTrip), before);
    assert.equal(JSON.stringify(data), before);
  }
});

test('reject mixed schemas, missing data, conflicting envelopes and expansions', () => {
  const row = { firstLongColumn: 'X', secondLongColumn: 1 };
  const rows = Array(5).fill(row);
  for (const tail of [
    1,
    null,
    [],
    { firstLongColumn: 'Y' },
    { ...row, secondLongColumn: undefined },
    { secondLongColumn: 2, firstLongColumn: 'Z' },
  ])
    assert.equal(display({ data: [...rows, tail], pack: true }), undefined);
  for (const data of [
    [],
    [row],
    [{ x: 1 }, { x: 2 }],
    { fields: [], rows },
    { nested: { rows } },
    { rows, other: { fields: [], rows: [] } },
  ])
    assert.equal(display({ data, pack: true }), undefined);
});

test('a resolved reference takes priority over a smaller table view', () => {
  const data = { leader: '3', bands: Array.from({ length: 8 }, (_, i) => ({ code: String(i), name: 'Band ' + i })) };
  const options = { data, pack: true, properties, refs };
  assert.equal(display(options).kind, 'rows');
  assert.deepEqual(display({ ...options, restore: true }), restore(data));
});

test('use UTF-8 payload size even when the packed string has more code units', () => {
  const data = [{ 参加希望人数: 5 }, { 参加希望人数: 8 }];
  const before = JSON.stringify(data);
  const after = JSON.stringify(display({ data, pack: true }).data);
  assert(after.length > before.length);
  assert(Buffer.byteLength(after) < Buffer.byteLength(before));
});
