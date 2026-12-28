import { build } from '../meter/node_modules/esbuild/lib/main.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
function read(f) {
  return readFileSync(f, 'utf8');
}
function load(name) {
  return JSON.parse(read('dist/' + name + '.json'));
}
const extra = load('golf-extra'),
  perf = load('golf-perf2').aggregate;
const budget = Object.fromEntries(
  Object.entries(extra).map(([key, { size, measured }]) => [
    key,
    {
      size,
      total: measured.total,
      byLanguage: measured.byLanguage,
      time: Math.max(...Object.values(perf[key].profiles).map(v => v.p95)),
    },
  ]),
);
const wasm = Object.fromEntries(
  ['msp', 'equation', 'one', 'tiny', 'inline', 'micro', 'small'].map(k => [
    k,
    readFileSync('dist/' + k + '.wasm').toString('base64'),
  ]),
);
const studies = {
  ...load('live').summary,
  ...(existsSync('dist/equation-live.json') ? load('equation-live').summary : {}),
};
const cfg = { budget, wasm, studies, licenses: read('demo/NOTICE.txt') };
const page = await build({
  entryPoints: ['demo/page.mjs'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2024',
  charset: 'utf8',
  minify: true,
  define: { 'import.meta.msp': JSON.stringify(cfg) },
});
const source = page.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = read('demo/index.html')
  .replace('/* css */', () => read('demo/style.css'))
  .replace('/* bundle */', () => source);
writeFileSync('dist/try.html', html);
const tool = await build({
  entryPoints: ['meter/run.mjs'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  charset: 'utf8',
  minify: true,
});
writeFileSync('dist/measure.mjs', tool.outputFiles[0].text);
console.log(
  'offline demo',
  Buffer.byteLength(html),
  'bytes, evaluation CLI',
  tool.outputFiles[0].contents.length,
  'bytes',
);
