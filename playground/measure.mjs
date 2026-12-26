// Run from the repository root after building the SDKs and Playground.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const sizes = {};
const timings = {};

async function bundle(name, entry, platform) {
  const { outputFiles, metafile } = await build({
    stdin: { contents: `export { ${name} } from '@agent-inside/${entry}'`, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    splitting: true,
    format: 'esm',
    target: 'es2022',
    platform,
    metafile: true,
    write: false,
    outdir: 'dist',
  });
  // Follow shared static chunks once. Emitted bytes include lazy and unused output files.
  const initial = new Set();
  function visit(file) {
    if (initial.has(file)) return;
    initial.add(file);
    for (const item of metafile.outputs[file].imports)
      if (!item.external && item.kind !== 'dynamic-import') visit(item.path);
  }
  visit(Object.keys(metafile.outputs).find(path => metafile.outputs[path].entryPoint === '<stdin>'));
  let total = 0;
  let eager = 0;
  for (const file of outputFiles) {
    const bytes = gzipSync(file.contents, { level: 9 }).length;
    total += bytes;
    if (initial.has(relative(process.cwd(), file.path).split(sep).join('/'))) eager += bytes;
  }
  sizes[name + ' initial gzip'] = eager;
  sizes[name + ' emitted gzip'] = total;
}

for (const name of ['tool', 'createAgent', 'memoryStorage']) await bundle(name, 'core', 'browser');
await bundle('redisStorage', 'core/redis', 'browser');
await bundle('openRouterJev', 'core/openrouter', 'browser');
await bundle('createMcpServer', 'mcp', 'node');
await bundle('protectMcp', 'auth', 'node');
sizes['Wasm'] = statSync('sdk/typescript/core/dist/turn_bg.wasm').size;
const packs = JSON.parse(
  execFileSync('npm', [
    'pack',
    '--dry-run',
    '--json',
    './sdk/typescript/core',
    './sdk/typescript/mcp',
    './sdk/typescript/auth',
  ]),
);
for (const pack of packs) sizes[pack.name + ' tgz'] = pack.size;
const wheels = readdirSync('dist').filter(name => name.startsWith('agent_inside-') && name.endsWith('.whl'));
if (wheels.length !== 1) throw new Error('Expected one built agent-inside wheel in dist');
sizes['Python wheel'] = statSync('dist/' + wheels[0]).size;
const index = readFileSync('playground/dist/index.html', 'utf8');
const assets = [...index.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]);
if (!assets.length) throw new Error('Missing Playground assets');
sizes['Playground linked JS + CSS'] = [...new Set(assets)].reduce(
  (sum, file) => sum + statSync('playground/dist/' + file).size,
  0,
);

for (const [sdk, cmd, script] of [
  ['Node', process.execPath, 'scripts/measure-turn.mjs'],
  ['Python', '.venv/bin/python', 'scripts/measure_turn.py'],
]) {
  const samples = Array.from({ length: 7 }, () => JSON.parse(execFileSync(cmd, [script])));
  for (const key of Object.keys(samples[0]))
    timings[sdk + ' ' + key] = samples.map(sample => sample[key]).sort((a, b) => a - b)[3];
}
const previous = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
const lines = ['### SDK measurements', '', '| Metric | Current | Base |', '| --- | ---: | ---: |'];
for (const [group, values] of Object.entries({ sizes, timings })) {
  for (const [label, value] of Object.entries(values)) {
    const unit = group === 'sizes' ? 'bytes' : 'ms';
    const base = previous[group]?.[label];
    lines.push(`| ${label} (${unit}) | ${+value.toFixed(4)} | ${Number.isFinite(base) ? +base.toFixed(4) : '—'} |`);
  }
}
const summary = lines.join('\n') + '\n';
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
writeFileSync('dist/measurements.json', JSON.stringify({ sizes, timings }, null, 2) + '\n');
