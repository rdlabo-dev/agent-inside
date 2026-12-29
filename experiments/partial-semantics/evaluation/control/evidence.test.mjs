import assert from 'node:assert/strict';
import test from 'node:test';
import { evidence } from './evidence.mjs';

test('the E3 veto rejects every forbidden retry but cannot validate an unrelated proposal', () => {
  const { forced } = evidence();
  assert.equal(forced.length, 16);
  for (const r of forced) assert.equal(r.blocked, r.gold !== 'retry');
  assert.ok(forced.some(r => r.gold === 'retry'));
  assert.ok(forced.some(r => r.gold === 'stop' && !r.verifyBlocked));
});

test('the pilot default is optimistic when a replay fact is missing', () => {
  const { retry } = evidence();
  for (const row of retry) assert.equal(row.gated, row.expected, row.name);
  assert.ok(retry.some(row => row.pilot && !row.expected));
  assert.ok(retry.some(row => row.gated));
});

test('an authorized alternative can restore an explicit target but cannot replace one', () => {
  const { repair } = evidence();
  for (const row of repair) assert.equal(row.gated, row.expected, row.name);
  const [restored, different] = repair;
  assert.equal(restored.pilot, different.pilot);
  assert.equal(restored.gated, 'A');
  assert.equal(different.gated, null);
});
