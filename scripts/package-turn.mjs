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

const bytes = readFileSync(join(out, 'turn_bg.wasm'), 'base64');
// Copy directly into the Wasm buffer to avoid materializing an array of characters.
appendFileSync(
  bindings,
  `
function decodeTurn() {
  const binary = atob('${bytes}');
  const buffer = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i);
  return buffer;
}
` + loader('decodeTurn()'),
);
unlinkSync(join(out, 'turn_bg.wasm.d.ts'));
