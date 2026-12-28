// Post hoc inspection of every emission of the locked inline candidate
// on FLORES-200 dev. No claims about missing edges outside the gold rows.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { load, followup } from './load.mjs';
function read(x) {
  return JSON.parse(readFileSync('dist/' + x + '.json'));
}
const { parse, size } = await load(followup.find(s => s[0] === 'inline'));
assert.ok(readFileSync('golf/extra.sha256', 'utf8').includes(size.sha256 + '  dist/inline.wasm'));
const data = read('dev'),
  selected = new Set(read('dev-ids'));
const hits = [];
for (const [lang, lines] of Object.entries(data))
  for (const [i, text] of lines.entries()) {
    for (const [relation, [a, b], [c, d]] of parse(text)) {
      assert.equal(relation, 'unit');
      hits.push([i + 1, lang, a, b, c, d].join(':'));
    }
  }
const digest = createHash('sha256').update(hits.join('\n')).digest('hex');
assert.equal(digest, 'e9715a6fd3e8510a2bd73d087fe10b21b616ea3cc74d8ed1470019f71177c4a8');
const errors = {
  '43:fr:95:98:100:102': 'grouped number',
  '43:fi:63:66:67:69': 'grouped number',
  '325:fr:88:91:92:94': 'grouped number',
  '430:vi:67:74:75:77': 'area unit',
  '430:vi:129:136:137:139': 'area unit',
  '430:vi:211:217:218:220': 'area unit',
  '892:fr:45:48:50:52': 'grouped number',
};
for (const span of Object.keys(errors)) assert.ok(hits.includes(span));
function result(items) {
  const fp = items.filter(id => Object.hasOwn(errors, id)).length;
  return { n: items.length, tp: items.length - fp, fp, precision: items.length ? 1 - fp / items.length : null };
}
function sampled(id) {
  return selected.has(+id.split(':')[0] - 1);
}
assert.equal(hits.length, 178);
const byLanguage = Object.fromEntries(
  Object.keys(data).map(lang => [lang, result(hits.filter(id => id.split(':')[1] === lang))]),
);
console.log(
  JSON.stringify(
    {
      digest,
      byLanguage,
      total: result(hits),
      prelabeled: result(hits.filter(sampled)),
      supplement: result(hits.filter(id => !sampled(id))),
      errors,
    },
    null,
    2,
  ),
);
