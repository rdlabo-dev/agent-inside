import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wasmDecoder } from '../../scripts/wasm-decoder.mjs';

const [, , wasm, out] = process.argv;
const bytes = readFileSync(join(wasm, 'engine_bg.wasm'));
writeFileSync(join(out, 'binary.js'), (await wasmDecoder(bytes, 'decode')) + 'export default decode;\n');
await build({
  entryPoints: [join(wasm, 'engine.js')],
  outdir: out,
  format: 'esm',
  minify: true,
});
