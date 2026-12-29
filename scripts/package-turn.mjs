import { deflateAsync } from '@gfx/zopfli';
import { build } from 'esbuild';
import { appendFileSync, copyFileSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
const bindings = join(out, 'turn.js');
const worker = join(out, 'turn.worker.js');

// Keep direct tool imports usable without instantiating WebAssembly.
function loader(module) {
  return `\nlet loaded = false;
export function loadTurn() {
  if (!loaded) { initSync({module: ${module}}); loaded = true; }
  return Turn;
}\n`;
}
appendFileSync(join(out, 'turn.d.ts'), '\nexport function loadTurn(): typeof Turn;\n');

// Workers require a static import. Copy the bindings before adding the inline bytes.
copyFileSync(bindings, worker);
appendFileSync(worker, "\nimport compiled from './turn_bg.wasm';" + loader('compiled'));

// Keep turn.js self-contained for the browser and the Python playground.
// Only the synchronous decoder ships. Zopfli runs once during packaging.
const wasm = readFileSync(join(out, 'turn_bg.wasm'));
const compressed = await deflateAsync(wasm, { numiterations: 12 });
const license = readFileSync(new URL('./LICENSE', import.meta.resolve('fflate/package.json')), 'utf8');
const { outputFiles } = await build({
  stdin: { contents: "export { inflateSync } from 'fflate/browser';", resolveDir: import.meta.dirname },
  bundle: true,
  format: 'iife',
  globalName: 'fflate',
  minify: true,
  write: false,
});

appendFileSync(
  bindings,
  `
/*! fflate
${license}
*/
function decodeTurn() {
  const binary = atob('${Buffer.from(compressed).toString('base64')}');
  const buffer = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i);
  const zlib = globalThis.process?.getBuiltinModule?.('node:zlib');
  if (zlib?.inflateRawSync) return zlib.inflateRawSync(buffer);
  ${outputFiles[0].text}
  return fflate.inflateSync(buffer, { out: new Uint8Array(${wasm.length}) });
}
` + loader('decodeTurn()'),
);
unlinkSync(join(out, 'turn_bg.wasm.d.ts'));
