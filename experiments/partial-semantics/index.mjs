import { definition, graph, observe } from './structure.mjs';
import { bind, vocabulary } from './match.mjs';

const level = { syntax: 'strong', lexical: 'supported', context: 'weak' };
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });

function evidence(basis) {
  return { basis, level: level[basis] };
}

function unpack(wasm, n, source, context) {
  const rows = new Uint32Array(wasm.memory.buffer, wasm.output(), n);
  const words = decode.decode(new Uint8Array(wasm.memory.buffer, wasm.words(), wasm.size())).split('\0');
  const g = graph(source, context);
  let j = 0;
  for (let i = 0; i < n; i += 3) {
    const a = rows[i + 1],
      b = rows[i + 2];
    if (rows[i] === 0) {
      const anchor = { source, start: a, end: b };
      g.nodes.push({ kind: words[j++], anchor, value: words[j++], mode: words[j++], evidence: evidence(words[j++]) });
    } else {
      g.edges.push({ from: a, relation: words[j++], to: b, evidence: evidence(words[j++]) });
    }
  }
  return g;
}

export function createParser(bytes) {
  const module = bytes instanceof WebAssembly.Module ? bytes : new WebAssembly.Module(bytes);
  const wasm = new WebAssembly.Instance(module).exports;
  const limit = wasm.capacity();
  const vocab = new WeakMap(),
    owners = new WeakMap();
  function invoke(value, kind) {
    if (typeof value !== 'string' || value.length > limit || !value.isWellFormed()) return;
    const area = new Uint8Array(wasm.memory.buffer, wasm.input(), limit);
    const { read, written } = encode.encodeInto(value, area);
    if (read !== value.length) return;
    return wasm.analyze(written, kind);
  }
  function parse(value, kind, source, context) {
    const n = invoke(value, kind);
    if (!n) return;
    return unpack(wasm, n, source, context);
  }
  function text(value, { source = 'utterance', ...context } = {}) {
    if (!['utterance', 'description'].includes(source)) return;
    return parse(value, source === 'utterance' ? 0 : 1, source, context);
  }
  function register({ name, description, inputSchema, outputSchema }, schema = name) {
    const context = { tool: name, schema };
    const describe = d => parse(d, 2, 'description', context);
    const parts = {
      description: text(description, { source: 'description', ...context }),
      inputSchema: definition(inputSchema, 'inputSchema', context, describe),
      outputSchema: definition(outputSchema, 'outputSchema', context, describe),
    };
    for (const schema of [parts.inputSchema, parts.outputSchema]) if (schema) vocab.set(schema, vocabulary(schema));
    return parts;
  }
  function compare(...parts) {
    if (parts.some(v => typeof v !== 'string' || v.includes('\0'))) return;
    const n = invoke(parts.join('\0'), 3);
    if (n === 1 || n === 2) return n === 1;
  }
  function read(schema, value, context) {
    if (!vocab.has(schema)) return;
    const g = observe(schema, value, context);
    if (g) owners.set(g, schema);
    return g;
  }
  function match(value, g) {
    const owner = owners.get(g);
    if (!owner) return;
    return bind(value, text(value), vocab.get(owner), g, compare);
  }
  return { text, register, observe: read, match, memoryBytes: () => wasm.memory.buffer.byteLength };
}
