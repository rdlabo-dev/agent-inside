import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';

let engine;

function load() {
  if (!engine) {
    const core = createRequire(import.meta.url)('./dist/engine.js');
    core.initSync({ module: readFileSync(new URL('./dist/engine_bg.wasm', import.meta.url)) });
    engine = core;
  }
  return engine;
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Input is the adapter's *public* snapshot after dispatch and validation.
// No tool callbacks, application context, history or output changes.
function apply(ids, { question, reads }) {
  if (typeof question !== 'string' || !Array.isArray(reads) || !reads.length) return;
  const { name, properties } = reads[0];
  if (typeof name !== 'string' || !name || !record(properties) || Object.keys(properties).length !== 1) return;
  const [field] = Object.keys(properties);
  const { type, description } = properties[field];
  if (!['integer', 'number'].includes(type) || typeof description !== 'string') return;
  const tokens = [];
  for (const read of reads) {
    if (read.name !== name || !isDeepStrictEqual(read.properties, properties)) return;
    const row = read.value;
    if (!record(row) || Object.keys(row).length !== 1 || !Object.hasOwn(row, field)) return;
    const value = row[field];
    if (!Number.isFinite(value) || (type === 'integer' && !Number.isInteger(value))) return;
    tokens.push(JSON.stringify(value));
  }
  const result = engine.evaluate(ids, question, field, description, tokens);
  if (!result) return;
  const [plugin, ...facts] = result;
  return facts.map(fact => ({ plugin, field, fact }));
}

export function install(plugins) {
  if (!Array.isArray(plugins)) throw new TypeError('Invalid plugins');
  const ids = [...plugins];
  if (!ids.every(id => typeof id === 'string')) throw new TypeError('Invalid plugins');
  if (!ids.length) return () => undefined;
  if (!load().registered(ids)) throw new TypeError('Unknown or duplicate calculator');
  return batch => {
    try {
      return apply(ids, batch);
    } catch {
      return undefined;
    }
  };
}
