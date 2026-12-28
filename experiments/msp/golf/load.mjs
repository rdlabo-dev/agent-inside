import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { open } from './wasm.mjs';
import { createParser } from '../msp.mjs';
export const candidates = [
  ['phrase', 'mjs', 1000],
  ['rules', 'mjs', 5000],
  ['selected', 'mjs', 5000],
  ['preserved', 'mjs', 5000],
  ['one', 'wasm', 1000],
  ['tiny', 'wasm', 5000],
  ['micro', 'wasm', 10000],
  ['small', 'wasm', 50000],
  ['msp', 'wasm', 100000],
];
export const followup = [
  ['window', 'mjs', 1000],
  ['inline', 'wasm', 1000],
];
function digest(b) {
  return createHash('sha256').update(b).digest('hex');
}
export async function load([name, ext, budget]) {
  const file = 'dist/' + name + '.' + ext;
  const bytes = readFileSync(file);
  const size = { bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, sha256: digest(bytes), budget };
  assert(size.bytes <= budget);
  let parse;
  if (ext === 'mjs') {
    parse = (await import('../' + file)).default;
  } else {
    const module = new WebAssembly.Module(bytes);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    size.initialBytes = new WebAssembly.Instance(module).exports.memory.buffer.byteLength;
    if (name === 'msp') {
      const graph = createParser(bytes);
      parse = s => {
        const g = graph(s);
        return g.edges.map(x => [x.relation, g.nodes[x.from].span, g.nodes[x.to].span]);
      };
    } else {
      parse = open(bytes);
      size.beforeOz = readFileSync('dist/' + name + '.raw.wasm').length;
    }
  }
  return { name, parse, size };
}
