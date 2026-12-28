import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createParser } from '../msp.mjs';

export const bytes = readFileSync(process.env.MSP_WASM || 'dist/msp.wasm');
export const parse = createParser(bytes);

export function rows(name) {
  return readFileSync('test/' + name + '.tsv', 'utf8')
    .trimEnd()
    .split('\n')
    .map(line => line.split('\t'));
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export function verify(text, graph) {
  const raw = Buffer.from(text);
  const spans = new Set();
  const parts = graph.nodes.map(({ id, span: [a, b], kind, value }, i) => {
    assert.equal(id, i);
    assert.ok(Number.isInteger(a) && Number.isInteger(b) && 0 <= a && a < b && b <= raw.length);
    const source = decoder.decode(raw.subarray(a, b));
    assert.ok(Buffer.from(source).equals(raw.subarray(a, b)));
    if (value !== undefined) {
      assert.equal(kind, 'number');
      assert.match(value, /^-?[0-9]+(?:\.[0-9]+)?$/);
    }
    assert.ok(!spans.has(a + ',' + b), 'duplicate span ' + text);
    spans.add(a + ',' + b);
    return source;
  });
  const targets = { quantity: 'entity', unit: 'unit', minimum: 'comparison', maximum: 'comparison', range: 'number' };
  for (const { from, to, relation, evidence } of graph.edges) {
    assert.ok(from !== to && Object.hasOwn(targets, relation));
    assert.equal(graph.nodes[from].kind, 'number');
    assert.equal(graph.nodes[to].kind, targets[relation]);
    assert.equal(evidence, relation === 'quantity' ? 'structural' : 'explicit');
    assert.ok(graph.nodes[from].value !== undefined);
  }
  return parts;
}
