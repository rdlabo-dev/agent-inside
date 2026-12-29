import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opening } from './opening.mjs';

const prefix = 'Verify current facts with authorized tools. ';
const user = { role: 'user', content: prefix + '今の数値を確認して。' };
const head = { role: 'developer', content: prefix + '日時を保持する。', type: 'message' };
const raw = { input: [head, user] };
const edited = { ...head, content: '日時を保持する。' };

test('only one leading sentence may be removed, independently of tool definitions', () => {
  const body = { input: [edited, user], tools: [] };
  assert.equal(opening(raw, body, true), 44);
  assert.equal(opening({ input: [{ ...head, content: prefix + head.content }, user] }, raw, true), 44);
  assert.throws(() => opening(raw, raw, true));
  assert.throws(() => opening(raw, body, false));
  assert.equal(opening(raw, structuredClone(raw), false), 0);
});

test('an inapplicable prefix leaves every input item unchanged', () => {
  for (const first of [user, { ...head, content: 'Other. ' + head.content }, { ...head, content: [prefix] }]) {
    const request = { input: [first, head] };
    assert.equal(opening(request, structuredClone(request), true), 0);
    assert.throws(() => opening(request, { input: [first, edited] }, true));
  }
});

test('the verifier rejects collateral changes to metadata, text or message order', () => {
  for (const input of [
    [{ ...edited, type: 'other' }, user],
    [{ ...edited, content: '' }, user],
    [edited, { ...user, content: '今の数値を確認して。' }],
    [user, edited],
    [edited],
    [edited, user, user],
  ]) {
    assert.throws(() => opening(raw, { input }, true), /initial model input/);
  }
});
