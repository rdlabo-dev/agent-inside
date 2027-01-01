import assert from 'node:assert/strict';
import test from 'node:test';
import { orderReport, orders } from './order.mjs';

const base = { orderBy: 'kg', tieBreak: 'id', select: 'id', direction: 'desc', limit: 1 };

test('keep row identity and ties, skip a whole column for one unsupported cell', () => {
  const rows = [
    { id: 'Z', kg: 455, old: 518 },
    { id: 'P', kg: 455, old: 499 },
    { id: 'V', kg: 610, old: 490 },
  ];
  const before = structuredClone(rows);
  assert.deepEqual(orders(rows), { kg: [[1, 2], [3]], old: [[3], [2], [1]] });
  const counts = orderReport([{ rows, complete: true, plan: { ...base, rows: [1, 2] }, expected: 'P' }]);
  assert.equal(counts.exact, 1);
  assert.equal(counts.reverseLosses, 1); // Z would precede P.
  assert.equal(counts.truncateLosses, 1); // V is ineligible.
  assert.deepEqual(rows, before);
  for (const value of [null, '455', 1.5, 2 ** 53, false, undefined]) {
    rows[1].kg = value;
    if (value === undefined) delete rows[1].kg;
    assert.deepEqual(orders(rows), { old: [[3], [2], [1]] });
    const held = orderReport([{ rows, complete: true, plan: { ...base, rows: [1, 2] }, expected: '?' }]);
    assert.equal(held.held, 1);
  }
});

test('order alone loses a threshold, and raw numbers cannot establish a common unit', () => {
  const a = [{ cm: 119 }, { cm: 120 }];
  const b = [{ cm: 120 }, { cm: 121 }];
  assert.deepEqual(orders(a), orders(b));
  assert.notEqual(a.filter(r => r.cm >= 120).length, b.filter(r => r.cm >= 120).length);

  // Same numeric order. The longest piece changes from row 2 to row 1.
  const same = [
    { size: 2, unit: 'cm' },
    { size: 120, unit: 'cm' },
  ];
  const mixed = [{ size: 2, unit: 'm' }, same[1]];
  assert.deepEqual(orders(same), orders(mixed));
  const cm = row => row.size * (row.unit === 'm' ? 100 : 1);
  assert.ok(cm(same[0]) < cm(same[1]));
  assert.ok(cm(mixed[0]) > cm(mixed[1]));
});

test('check group decoding against direct sorting across ties, filters, directions and limits', () => {
  const cases = [];
  for (let code = 0; code < 27; code++) {
    const rows = ['Z', 'A', 'P'].map((id, i) => ({ id, kg: Math.floor(code / 3 ** i) % 3 }));
    for (let mask = 0; mask < 8; mask++) {
      const eligible = [1, 2, 3].filter(i => mask & (1 << (i - 1)));
      for (const direction of ['asc', 'desc']) {
        const sign = direction === 'asc' ? 1 : -1;
        const sorted = eligible
          .map(i => rows[i - 1])
          .sort((a, b) => sign * (a.kg - b.kg) || a.id.charCodeAt(0) - b.id.charCodeAt(0));
        for (const limit of [1, 2, 3]) {
          const plan = { ...base, rows: eligible, direction, limit };
          const expected =
            sorted
              .slice(0, limit)
              .map(row => row.id)
              .join(',') || 'NONE';
          cases.push({ rows, complete: true, plan, expected });
        }
      }
    }
  }
  assert.equal(orderReport(cases).exact, 1296);
});
