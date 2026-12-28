import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cpus, platform, arch } from 'node:os';
import { createParser } from '../msp.mjs';

const file = process.env.MSP_WASM || 'dist/msp.wasm';
const bytes = readFileSync(file);
const patterns = {
  plain: 'An unstructured question about an unknown place. Tell me more about it. ',
  japanese: '17匹のカエルと3羽の鳥を、2つの部屋に入れる。ワインは3本。注文 #42 は取り消さないで。 ',
  mixed: '🪶 ๑๗ kg、१७ कमरे、¥5,000 以上。If 3 cups of sugar, 19:30. #301 「確認」 ',
  dense: '1% ',
  bounds: '≥1%;',
  independent: '1 2 3 4 ',
  longDigits: '０１２３４５６７８９',
};
function text256(s) {
  const chars = Array.from(s);
  return Array.from({ length: 256 }, (_, i) => chars[i % chars.length]).join('');
}
const start = performance.now();
const parse = createParser(bytes);
const initMs = performance.now() - start;
const input = text256(patterns.mixed);
const initial = performance.now();
parse(input);
const firstMs = performance.now() - initial;
const warmup = 300,
  samples = 2000;
let check = 0;
const workloads = {};
for (const [kind, pattern] of Object.entries(patterns)) {
  const text = text256(pattern);
  assert.equal([...text].length, 256);
  const ref = parse(text);
  for (let i = 0; i < warmup; i++) parse(text);
  const times = [];
  for (let i = 0; i < samples; i++) {
    const t = performance.now();
    const graph = parse(text);
    times.push(performance.now() - t);
    check += graph.nodes.length;
  }
  times.sort((a, b) => a - b);
  const rank = p => +times[Math.ceil(p * times.length) - 1].toFixed(5);
  workloads[kind] = {
    bytes: Buffer.byteLength(text),
    nodes: ref.nodes.length,
    edges: ref.edges.length,
    p50: rank(0.5),
    p95: rank(0.95),
    p99: rank(0.99),
    max: rank(1),
  };
}
const { memory, input: address, analyze } = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const memoryBytes = { initial: memory.buffer.byteLength };
for (const s of ['1%'.repeat(128), '1%'.repeat(8192)]) {
  new TextEncoder().encodeInto(s, new Uint8Array(memory.buffer, address(), s.length));
  const resultBytes = analyze(s.length, 3);
  memoryBytes[s.length] = { allocated: memory.buffer.byteLength, resultBytes };
}
const info = {
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  imports: WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length,
  loaderBytes: readFileSync('msp.mjs').length,
  node: process.version,
  cpu: cpus()[0].model,
  platform: platform() + ' ' + arch(),
  warmup,
  samples,
  initMs,
  firstMs,
  units: 'ms',
  workloads,
  memoryBytes,
  check,
};
console.log(JSON.stringify(info, null, 2));
