// Only after the candidate and label manifests are frozen.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { candidates, load, followup } from './load.mjs';
import { score, verify } from './metric.mjs';

function read(x) {
  return readFileSync(x, 'utf8');
}
function hash(s) {
  return createHash('sha256').update(s).digest('hex');
}
const extra = process.argv.includes('--extra');
const split = extra ? 'dev' : 'devtest';
const corpus = JSON.parse(read('dist/' + split + '.json'));
const selected = new Set(JSON.parse(read('dist/' + split + '-ids.json')));
const names = { u: 'unit', q: 'quantity', r: 'range', l: 'minimum', h: 'maximum' };
const sample = read(extra ? 'golf/extra-gold.tsv' : 'golf/gold.tsv')
  .trim()
  .split('\n')
  .map(row => {
    const [line, lang, digest, fields] = row.split('\t');
    assert(selected.has(Number(line) - 1));
    const text = corpus[lang][Number(line) - 1];
    assert.equal(hash(text).slice(0, 16), digest);
    const gold =
      fields === '-'
        ? []
        : fields.split(' ').map(field => {
            const [r, ...values] = field.split(':');
            const [a, b, c, d] = values.map(Number);
            assert(names[r]);
            return [names[r], [a, b], [c, d]];
          });
    return [lang, text, gold, Number(line)];
  });
assert.equal(new Set(sample.map(([lang, , , i]) => lang + i)).size, 450);
if (!extra) assert.equal(sample.flatMap(x => x[2]).length, 460);
const manifest = new Map(
  (read('golf/candidates.sha256') + read('golf/extra.sha256'))
    .trim()
    .split('\n')
    .map(line => line.split('  ').reverse()),
);
const out = {};
for (const spec of extra ? [...candidates, ...followup] : candidates) {
  const { name, parse, size } = await load(spec);
  assert.equal(size.sha256, manifest.get('dist/' + spec[0] + '.' + spec[1]));
  const measured = score(sample, parse);
  const unscored = { n: 0, emitting: 0, edges: 0 };
  for (const texts of Object.values(corpus)) {
    for (const [i, text] of texts.entries()) {
      if (selected.has(i)) continue;
      const edges = parse(text);
      verify(text, edges);
      assert.deepEqual(edges, parse(text));
      unscored.n++;
      unscored.emitting += Number(edges.length > 0);
      unscored.edges += edges.length;
    }
  }
  assert.equal(unscored.n + sample.length, extra ? 14955 : 15180);
  out[name] = { size, measured, unscored };
}
console.log(JSON.stringify(out, null, 2));
