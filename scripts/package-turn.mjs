import { appendFileSync, copyFileSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { wasmDecoder } from './wasm-decoder.mjs';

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
// Only the synchronous decoder ships. Compress once during packaging.
const wasm = readFileSync(join(out, 'turn_bg.wasm'));
appendFileSync(bindings, (await wasmDecoder(wasm, 'decodeTurn')) + loader('decodeTurn()'));
unlinkSync(join(out, 'turn_bg.wasm.d.ts'));
