import test from 'node:test';
import assert from 'node:assert/strict';
test('a result cursor never applies an old offset to changed data', async () => {
  const { pageToolResult } = await import('@agent-inside/core/tools');
  const small = { items: [1] };
  assert.deepEqual(await pageToolResult(small), small);
  const first = await pageToolResult({ items: ['🍷'.repeat(3000)] });
  assert.ok(first.nextCursor);
  assert.ok(Buffer.byteLength(JSON.stringify(first)) <= 8192);
  const second = await pageToolResult({ items: ['🍷'.repeat(3000)] }, first.nextCursor);
  assert.equal(second.restarted, false);
  assert.equal(second.nextCursor, null);
  assert.equal(JSON.parse(first.text + second.text).items[0], '🍷'.repeat(3000));
  const changed = await pageToolResult(small, first.nextCursor);
  assert.deepEqual(changed, { text: JSON.stringify(small), restarted: true, nextCursor: null });
  const digest = first.nextCursor.split(':')[0];
  const offset = first.text.indexOf('🍷') + 1;
  for (const cursor of [digest + ':' + offset, first.nextCursor + ':extra']) {
    const restarted = await pageToolResult({ items: ['🍷'.repeat(3000)] }, cursor);
    assert.deepEqual(restarted, { ...first, restarted: true });
  }
});
