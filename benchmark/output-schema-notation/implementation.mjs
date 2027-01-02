import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { arms, normalize, format } from './format.mjs';
import { fixtures } from './fixtures.mjs';

const schemas = fixtures().flatMap(t => t.defs.map(d => d.schema));
const source = readFileSync('format.mjs', 'utf8');
const rows = [
  'arm,shared_source_lines,renderer_lines,dependencies,median_us_per_schema,retained_heap_bytes_per_output,minified_js_bytes,gzip_js_bytes,core_delta,wasm_delta',
];
for (const arm of arms) {
  function convert(s) {
    return format(normalize(s), arm);
  }
  let times = [];
  for (let i = 0; i < 31; i++) {
    const start = performance.now();
    const outputs = schemas.map(convert);
    times.push(((performance.now() - start) * 1000) / outputs.length);
  }
  global.gc();
  const before = process.memoryUsage().heapUsed;
  global.retained = Array.from({ length: 30 }, () => schemas.map(convert));
  global.gc();
  const memory = (process.memoryUsage().heapUsed - before) / (global.retained.length * schemas.length);
  global.retained = null;
  const start = source.indexOf('function literal');
  const end = source.indexOf('export function format');
  const renderer =
    arm === 'D'
      ? source.slice(start, end) + 'export function convert(s){const n=normalize(s);return literal(n)+comment(n)}'
      : source
          .slice(end)
          .replace("  if (arm === 'D') return literal(root) + comment(root);", '')
          .replace(
            'export function format(root, arm) {',
            "export function convert(s){ const root=normalize(s),arm='" + arm + "';",
          );
  const js = buildSync({
    stdin: { contents: source.slice(0, start) + renderer },
    write: false,
    minify: true,
    format: 'esm',
  }).outputFiles[0].contents;
  rows.push(
    [
      arm,
      source.slice(0, start).trim().split('\n').length,
      renderer.trim().split('\n').length,
      0,
      times.sort((a, b) => a - b)[15].toFixed(3),
      Math.round(memory),
      js.length,
      gzipSync(js).length,
      'NA',
      'NA',
    ].join(','),
  );
}
writeFileSync('results/implementation-cost.csv', rows.join('\n') + '\n');
