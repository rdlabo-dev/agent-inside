import { appendFileSync, copyFileSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
const bindings = join(out, 'turn.js');
const worker = join(out, 'turn.worker.js');

// Workers require a static import. Copy the bindings before adding the inline bytes.
copyFileSync(bindings, worker);
appendFileSync(worker, "\nimport compiled from './turn_bg.wasm';\ninitSync({ module: compiled });\n");

// Keep the default entry standalone for Node, browsers and the Python playground.
const bytes = readFileSync(join(out, 'turn_bg.wasm'), 'base64');
appendFileSync(bindings, `\ninitSync({module:Uint8Array.from(atob('${bytes}'),c=>c.charCodeAt(0))});\n`);
unlinkSync(join(out, 'turn_bg.wasm.d.ts'));
