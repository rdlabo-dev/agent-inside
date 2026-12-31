import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

// Generate a self-contained synchronous loader. Inflate once, on first use.
export async function wasmDecoder(wasm, name) {
  const compressed = deflateRawSync(wasm, { level: 9 });
  const license = readFileSync(new URL('./LICENSE', import.meta.resolve('fflate/package.json')), 'utf8');
  const { outputFiles } = await build({
    stdin: { contents: "export { inflateSync } from 'fflate/browser';", resolveDir: import.meta.dirname },
    bundle: true,
    format: 'iife',
    globalName: 'fflate',
    minify: true,
    write: false,
  });
  return `
/*! fflate
${license}
*/
function ${name}() {
  const binary = atob('${compressed.toString('base64')}');
  const buffer = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i);
  const zlib = globalThis.process?.getBuiltinModule?.('node:zlib');
  if (zlib?.inflateRawSync) return zlib.inflateRawSync(buffer);
  ${outputFiles[0].text}
  return fflate.inflateSync(buffer, { out: new Uint8Array(${wasm.length}) });
}
`;
}
