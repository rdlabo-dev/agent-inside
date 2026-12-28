// Do not load final-test data from here. This selector intentionally has
// access to the previously scored development sets and nothing else.
import { buildSync } from '../meter/node_modules/esbuild/lib/main.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { compile } from './engine.mjs';
import { score } from './metric.mjs';
import { dev, first } from './development.mjs';
import assert from 'node:assert/strict';

function read(name) {
  return readFileSync('golf/' + name, 'utf8').trimEnd();
}
function build(source) {
  return buildSync({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true,
    format: 'esm',
    charset: 'utf8',
    minify: true,
    target: 'es2024',
    write: false,
  }).outputFiles[0].text;
}
const stats = {};
function save(name, code) {
  const bytes = Buffer.byteLength(code);
  stats[name] = { bytes, gzip: gzipSync(code, { level: 9 }).length };
  writeFileSync('dist/' + name + '.mjs', code);
  return bytes;
}
const header = read('engine.mjs');
const core = save('engine', build(header));
assert(core <= 1000);
assert(save('phrase', build(read('phrase.mjs'))) <= 1000);
const source = read('rules.txt');
const items = source.split('\n');
function assemble(lines) {
  const decl = header.replace('export function', 'function');
  return build(decl + '\nexport default compile(' + JSON.stringify(lines.join('\n')) + ')');
}
const total = save('rules', assemble(items));
assert(total <= 5000 && total - core <= 4000);

// Collapse only lists of literal alternatives sharing a complete template.
// Keep other expressions distinct (capturing groups are role labels).
function merge(lines) {
  const groups = new Map();
  for (const [i, s] of lines.entries()) {
    const m = s.match(/\(([\p{L}%°²³/]+(?:\|[\p{L}%°²³/]+)+)\)/u);
    const key = m ? s.replace(m[0], '()') : i;
    if (!groups.has(key)) groups.set(key, { text: s, values: new Set() });
    if (m) for (const x of m[1].split('|')) groups.get(key).values.add(x);
  }
  return [...groups].map(([key, { text, values }]) =>
    values.size ? key.replace('()', '(' + [...values].join('|') + ')') : text,
  );
}
function evaluate(lines, corpus = dev) {
  const m = score(corpus, compile(lines.join('\n')), false);
  return { ...m, bytes: Buffer.byteLength(lines.join('\n')) };
}
// Greedy backward elimination. Prefer precision >= 99%, then TP, FP and
// finally bytes. Never remove the last true positive to get zero errors.
function better(a, b) {
  const high = x => x.precision >= 0.99;
  if (!a.tp) return false;
  if (high(a) !== high(b)) return high(a);
  if (!high(a) && a.precision !== b.precision) return a.precision > b.precision;
  if (a.tp !== b.tp) return a.tp > b.tp;
  if (a.fp !== b.fp) return a.fp < b.fp;
  return a.bytes < b.bytes;
}
function search(corpus) {
  const log = [];
  let active = merge(items);
  log.push({ original: evaluate(items, corpus), merged: evaluate(active, corpus) });
  for (;;) {
    let best = evaluate(active, corpus),
      drop;
    for (let i = 0; i < active.length; i++) {
      const m = evaluate(
        active.filter((_, k) => k !== i),
        corpus,
      );
      if (better(m, best)) {
        best = m;
        drop = i;
      }
    }
    if (drop === undefined) break;
    log.push({ removed: active[drop], result: best });
    active.splice(drop, 1);
  }
  return { active, log };
}
const { active, log } = search(dev);
const preserved = search([...dev, ...first]);
assert.equal(score(first, compile(preserved.active.join('\n')), false).recall, 1);
save('preserved', assemble(preserved.active));
save('selected', assemble(active));
writeFileSync('dist/search.json', JSON.stringify({ stats, log, active, preserved }, null, 2));
console.log(stats, 'removed', log.length - 1, 'chosen', evaluate(active));
