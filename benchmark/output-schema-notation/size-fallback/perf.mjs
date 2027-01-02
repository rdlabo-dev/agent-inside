import { sdk } from './trace.mjs';
import { run } from './offline.mjs';
import { statSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const [arm, mode] = process.argv.slice(2);
const m = await sdk(arm),
  dir = '../../../dist/' + arm + '/';
const options = { n: 32, i: mode === 'normal' ? 0 : 3 };
for (let i = 0; i < 15; i++) await run(m, options);
const times = [];
for (let i = 0; i < 61; i++) {
  const t = performance.now();
  await run(m, options);
  times.push(performance.now() - t);
}
const wasm = readFileSync(dir + 'dist/turn_bg.wasm');
function pkg(ext) {
  return statSync(dir + readdirSync(dir).find(f => f.endsWith(ext))).size;
}
console.log(
  [
    arm,
    mode,
    wasm.length,
    gzipSync(wasm, { level: 9 }).length,
    pkg('.tgz'),
    pkg('.whl'),
    times.sort((a, b) => a - b)[30].toFixed(3),
    process.resourceUsage().maxRSS,
  ].join(','),
);
