import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { rows } from './shared.mjs';
import { summarize } from './metrics.mjs';

function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}
const keys = { u: 'unit', q: 'quantity', r: 'range', l: 'minimum', h: 'maximum' };
const cases = [];
const gold = rows('blind-gold');
for (const line of readFileSync('test/blind-sha256.txt', 'utf8').trim().split('\n')) {
  const [hash, file] = line.split('  ');
  const data = readFileSync('dist/blind/' + file);
  assert.equal(digest(data), hash);
  const lang = file.slice(0, 2);
  const texts = data
    .toString()
    .split('\n')
    .filter(s => s.startsWith('# text ='))
    .map(s => s.replace(/^# text = ?/, ''))
    .filter(s => /\p{Nd}/u.test(s));
  const ordered = texts.map(s => [digest('msp-1|' + s), s]).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, text] of ordered.slice(0, 50)) {
    const [language, id, labels] = gold[cases.length];
    assert.equal(language, lang);
    assert.equal(key.slice(0, 20), id);
    const facts =
      labels === '-'
        ? []
        : labels.split(' ').map(spec => {
            const [letter, ...offsets] = spec.split(':');
            const [a, b, c, d] = offsets.map(Number);
            assert.ok(keys[letter]);
            for (const [i, j] of [
              [a, b],
              [c, d],
            ]) {
              assert.ok(i >= 0 && i < j && j <= Buffer.byteLength(text));
              new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(text).subarray(i, j));
            }
            return [keys[letter], [a, b], [c, d]];
          });
    cases.push([lang, text, facts, id]);
  }
}
assert.equal(cases.length, 150);
const unique = [...new Map(cases.map(c => [c[3], c])).values()];
if (import.meta.main) console.log(JSON.stringify({ all: summarize(cases), unique: summarize(unique) }, null, 2));

export { cases as annotated };
