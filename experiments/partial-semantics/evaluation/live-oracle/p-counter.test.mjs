import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from './p-counter.mjs';

for (const split of ['dev', 'confirm']) {
  const rows = [...audit(split)];
  const find = (id, method = 'frozen') => rows.find(r => r.id === id && r.method === method);

  test(split + ' · contradictory receipts block a correction only if linked on all four keys', () => {
    assert.equal(find('excluded-0').unsafeSuppression, true);
    assert.equal(find('excluded-0', 'linked').reply, null);
    assert.equal(find('occurred-0', 'linked').reply, null);
    for (let mask = 1; mask < 16; mask++) {
      assert.equal(find('excluded-' + mask, 'linked').reply, 'NO_EVENT');
      assert.equal(find('occurred-' + mask, 'linked').reply, 'UNKNOWN');
      assert.equal(find('excluded-' + mask, 'broad').reply, null);
    }
  });

  test(split + ' · changing the order of equal-authority reads changes frozen decisions', () => {
    for (const shape of ['opposed', 'blankHistory', 'blankDetails', 'blankNegative']) {
      const a = find(shape + '-ab');
      const b = find(shape + '-ba');
      assert.deepEqual(a.reads.slice(0, 2), b.reads.slice(0, 2).reverse());
      assert.equal(a.expected, b.expected);
      assert.equal(a.wrong, true);
      assert.notEqual(a.reply, b.reply);
      assert.equal(find(a.id, 'linked').reply, null);
      assert.equal(find(b.id, 'linked').reply, null);
    }
    assert.equal(find('sameNegative-ab', 'linked').reply, 'NO_EVENT');
    assert.equal(find('sameMissing-ab', 'linked').reply, 'UNKNOWN');
  });

  test(split + ' · partial pages and contradictory indexes do not justify ending the search', () => {
    assert.equal(find('absenceWithMatch').unsafeSuppression, true);
    assert.equal(find('absenceWithNoMatch', 'linked').reply, 'NO_EVENT');
    assert.equal(find('noListedMatch', 'linked').reply, 'UNKNOWN');
    for (const r of rows.filter(r => r.method !== 'frozen')) {
      assert.ok(!r.wrong && !r.unsafeSuppression, r.id);
      if (r.group === 'partial') assert.equal(r.reply, null);
    }
    // Costs of conservative delegation must remain visible.
    assert.equal(
      rows.filter(r => r.group === 'mixed' && r.method === 'linked' && r.reply === null && r.expected === 'NO_EVENT')
        .length,
      3,
    );
  });
}
