// A warning-only experiment. Do not write these signatures to storage or
// replace the model's summary. A valid correction can discard a number.
import assert from 'node:assert/strict';
import { createAgent, memoryStorage } from '@agent-inside/core';
import { parse, rows, verify } from './shared.mjs';

async function accepted(source, summary) {
  const storage = memoryStorage();
  let compressed = false;
  const agent = createAgent({
    model: {
      async doGenerate({ prompt, tools }) {
        const input = prompt.at(-1).content[0].text;
        if (input.startsWith('{')) {
          assert.deepEqual(tools, []);
          const data = JSON.parse(input);
          assert.equal(data.dialogue[0][0], source);
          assert.ok(!compressed);
          compressed = true;
          return { content: [{ type: 'text', text: JSON.stringify({ summary, goals: [] }) }] };
        }
        return { content: [{ type: 'text', text: 'OK' }] };
      },
    },
  });
  const { threadId } = await agent.run(source, { storage });
  for (let attempt = 0; attempt < 6 && !compressed; attempt++) await agent.run('A'.repeat(6000), { threadId, storage });
  assert.ok(compressed);
  return (await storage.load(threadId)).compression.summary;
}

function signatures(s) {
  const digits = parse(s, 1).nodes.map(n => n.value);
  const anchors = parse(s, 2);
  const graph = parse(s);
  assert.deepEqual(anchors.nodes, graph.nodes);
  assert.deepEqual(anchors.edges, []);
  const raw = Buffer.from(s);
  const parts = verify(s, graph);
  const label = n => [n.kind, n.value ?? parts[n.id]];
  const labels = graph.nodes.map(label);
  const ordered = anchors.nodes.toSorted((a, b) => a.span[0] - b.span[0]);
  const chunks = [];
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i - 1],
      b = ordered[i];
    const gap = raw.subarray(a.span[1], b.span[0]).toString();
    if (!gap.trim() && (a.kind === 'number') !== (b.kind === 'number')) chunks.push([label(a), label(b)]);
  }
  const relations = graph.edges.map(e => [e.relation, label(graph.nodes[e.from]), label(graph.nodes[e.to])]);
  const bag = items => items.map(item => JSON.stringify(item)).sort();
  return {
    anchors: bag(labels),
    B: bag(digits),
    orderedDigits: digits,
    C: bag([...labels, ...chunks]),
    D: bag([...labels, ...relations]),
  };
}
async function replay(file) {
  const result = {};
  const mismatches = {};
  const cases = rows(file);
  for (const [i, [meaning, category, source, summary]] of cases.entries()) {
    const saved = await accepted(source, summary);
    assert.equal(saved, summary);
    const original = signatures(source),
      restored = signatures(saved);
    const differs = key => JSON.stringify(original[key]) !== JSON.stringify(restored[key]);
    const checks = {
      A: saved !== summary,
      B: differs('B'),
      orderedDigits: differs('orderedDigits'),
      C: differs('C'),
      D: differs('D'),
      changedLinks: !differs('anchors') && differs('D'),
    };
    for (const [method, warned] of Object.entries(checks)) {
      const expected = meaning === 'changed';
      const type = expected ? (warned ? 'tp' : 'fn') : warned ? 'fp' : 'tn';
      const m = (result[method] ??= {});
      for (const group of ['total', category]) (m[group] ??= { tp: 0, fp: 0, fn: 0, tn: 0 })[type]++;
      if (warned !== expected) (mismatches[method] ??= []).push(i + 1);
    }
  }
  return { accepted: cases.length, result, mismatches };
}
console.log(JSON.stringify({ development: await replay('compression'), contrast: await replay('contrast') }, null, 2));
