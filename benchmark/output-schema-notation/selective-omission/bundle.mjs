import { build, transform } from 'esbuild';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const rows = {};
for (const arm of ['A', 'D', 'A2']) {
  const dir = '../../../dist/' + arm + '/dist/';
  const files = readdirSync(dir, { recursive: true })
    .filter(f => f.endsWith('.js'))
    .sort();
  const js = files.map(f => readFileSync(dir + f));
  const min = await Promise.all(
    js.map(async b =>
      Buffer.from((await transform(b.toString(), { minify: true, target: 'es2023', format: 'esm' })).code),
    ),
  );
  const bytes = b => b.reduce((n, v) => n + v.length, 0);
  const row = (rows[arm] = {
    js: bytes(js),
    minified: bytes(min),
    gzip: bytes(min.map(b => gzipSync(b, { level: 9 }))),
    brotli: bytes(min.map(b => brotliCompressSync(b))),
  });
  for (const key of ['all', 'agent', 'tool']) {
    const source = key === 'all' ? 'export *' : key === 'agent' ? 'export {createAgent,tool}' : 'export {tool}';
    const out = await build({
      stdin: { contents: source + ' from "' + dir + 'index.js";', resolveDir: process.cwd() },
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      target: 'es2023',
      treeShaking: key !== 'all',
      minify: true,
    });
    const data = out.outputFiles[0].contents;
    row[key] = data.length;
    row[key + '_gzip'] = gzipSync(data, { level: 9 }).length;
  }
}
writeFileSync('results/raw/bundle.json', JSON.stringify(rows, null, 2) + '\n');
