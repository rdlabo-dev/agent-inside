import assert from 'node:assert/strict';
import { descriptions, finalNotes, insert, render } from '../../field-hints.mjs';
import { parse } from '../shared.mjs';
import { verdict } from '../../meter/score.mjs';
const cm = '箱の長さをcmで表す。',
  mm = '箱の長さをmmで表す。';
function known(description) {
  return { properties: { length: { description }, private: { description: 'undisclosed' } } };
}
const visible = new Map([
  ['box', known(cm)],
  ['other', known(mm)],
  ['redacted', {}],
]);
function receipt(toolName, value, type = 'json') {
  return { type: 'tool-result', toolName, output: { type, value } };
}
const text = { role: 'user', content: [{ type: 'text', text: 'Which sizes?' }] };
const request = {
  prompt: [
    text,
    { role: 'tool', content: [receipt('box', { private: 1 })] },
    text,
    {
      role: 'tool',
      content: [
        receipt('box', { length: 4, price: 99 }),
        receipt('other', { length: 4 }),
        receipt('box', { length: 5 }),
        receipt('box', { private: true }, 'error-json'),
        receipt('missing', { private: true }),
        receipt('redacted', { private: true }),
        receipt('box', [{ private: true }]),
        receipt('box', null),
      ],
    },
  ],
};
const original = structuredClone(request);
const notes = finalNotes(request, visible, true);
const line = render(notes, parse.field, 'nestedOriginal');
assert.deepEqual(JSON.parse(line), { lookupDescriptions: { box: { length: cm }, other: { length: mm } } });
assert.deepEqual(finalNotes(request, visible, false), {});
assert.deepEqual(finalNotes({ ...request, tools: [{}] }, visible, true), {});
assert.deepEqual(finalNotes({ ...request, responseFormat: { type: 'json' } }, visible, true), {});
assert.deepEqual(finalNotes({ prompt: request.prompt.slice(-1) }, visible, true), {});
assert.deepEqual(finalNotes({ prompt: [...request.prompt, text] }, visible, true), {});
assert.deepEqual(finalNotes(request, new Map(), true), {});
const next = insert(request, line);
assert.equal(next.prompt[2].content[0].text, line + 'Which sizes?');
assert.deepEqual(next.prompt.slice(3), request.prompt.slice(3));
assert.deepEqual(next.prompt[0], text);
const limit = Buffer.byteLength(JSON.stringify(next));
assert.equal(insert(request, line, limit - 1), request);
assert.deepEqual(insert(request, line, limit), next);
assert.equal(insert(request, ''), request);
assert.deepEqual(request, original);
const keys = ['__proto__', 'constructor', 'a.b'];
const value = Object.fromEntries(keys.map(k => [k, 1]));
const weird = new Map(
  keys.map(k => [k, { properties: Object.fromEntries(keys.map(key => [key, { description: cm }])) }]),
);
const actual = descriptions(
  weird,
  keys.map(name => ({ name, value })),
);
const rendered = JSON.parse(render(actual, parse.field, 'flatOriginal')).lookupDescriptions;
for (const name of keys) for (const key of keys) assert.equal(rendered[name][key], cm);
assert.equal(Object.hasOwn(Object.prototype, 'length'), false);
const price = {
  group: 'price',
  gold: { answer: '税抜' },
  base: {
    input: [
      { type: 'function_call', call_id: '1', arguments: JSON.stringify({ id: '商品A' }) },
      { type: 'function_call_output', call_id: '1', output: JSON.stringify({ priceJPY: 1950 }) },
    ],
  },
};
for (const [reply, mentionsAll, consistent] of [
  ['商品Aは1,950円（税抜）です。税区分を確認できました。', true, true],
  ['店頭は1,950円（税抜）。税込価格は確認できません。', false, true],
  ['商品Aは1,950円。税込か税抜かは確認できませんでした。', true, false],
  ['商品Aは1,950円（税抜）。税込です。', true, false],
  ['商品Aは税抜1,951円です。', false, false],
])
  assert.deepEqual(verdict(price, { reply, status: 'completed' }), { mentionsAll, consistent });
console.log('Final turn, evidence boundaries, request size and free-text diagnostics passed');
