import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createParser } from '../index.mjs';

const parser = createParser(readFileSync(new URL('../dist/partial.wasm', import.meta.url)));

function rows(file) {
  return readFileSync(new URL(file, import.meta.url), 'utf8')
    .trimEnd()
    .split('\n')
    .map(line => JSON.parse(line));
}

function included({ level }) {
  return level === 'strong' || level === 'supported';
}

// Apply the same limited spelling normalization to predictions and labels.
function key([relation, left, right, mode]) {
  if (relation === 'target') right = right.trim().replace(/[A-Z]/g, c => c.toLowerCase());
  if (['time', 'quantity', 'comparison'].includes(relation))
    left = left.replace(/[０-９]/g, c => String(c.charCodeAt(0) - 0xff10));
  return JSON.stringify([relation, left, right, mode]);
}

function project(graph) {
  const facts = new Set();
  if (!graph) return facts;
  const { nodes, edges } = graph;
  for (const { kind, value, mode, evidence } of nodes) {
    if (included(evidence) && ['action', 'time', 'reference'].includes(kind)) facts.add(key([kind, value, '_', mode]));
  }
  for (const { relation, from, to, evidence } of edges) {
    if (!included(evidence)) continue;
    const left = nodes[from];
    if (relation === 'unit' && left.kind === 'value') {
      // A denominator in a rate does not add another independent quantity.
      if (edges.some(e => e.relation === 'per' && e.to === from)) continue;
      facts.add(key(['quantity', left.value, nodes[to].value, left.mode]));
    } else if (['target', 'comparison', 'negation'].includes(relation)) {
      facts.add(key([relation, left.value, nodes[to].value, left.mode]));
    }
  }
  return facts;
}

function percent(fraction) {
  return Number.isFinite(fraction) ? (100 * fraction).toFixed(2) + '%' : 'n/a';
}

function evaluateText() {
  const cases = rows('graph.jsonl');
  assert.equal(cases.length, 320);
  const languages = ['ja', 'en', 'es', 'zh'];
  const counts = {};
  let exact = 0;
  for (const { text, source, lang, split, expected } of cases) {
    const actual = project(parser.text(text, { source }));
    const gold = new Set(expected.map(key));
    if (actual.size === gold.size && actual.isSubsetOf(gold)) exact++;
    for (const fact of gold.union(actual)) {
      const [relation] = JSON.parse(fact);
      const predicted = actual.has(fact);
      const labeled = gold.has(fact);
      for (const group of ['total', lang, split, source, relation]) {
        const row = (counts[group] ??= { correct: 0, predicted: 0, expected: 0 });
        if (predicted) row.predicted++;
        if (labeled) row.expected++;
        if (predicted && labeled) row.correct++;
      }
    }
  }
  const recalls = languages.map(lang => counts[lang].correct / counts[lang].expected);
  for (const row of Object.values(counts)) {
    row.precision = percent(row.correct / row.predicted);
    row.recall = percent(row.correct / row.expected);
  }
  const groups = new Set([
    'total',
    ...languages,
    'general',
    'novel',
    'utterance',
    'description',
    ...Object.keys(counts),
  ]);
  console.table(Object.fromEntries(Array.from(groups, name => [name, counts[name]])));
  console.log('Macro recall:', percent(recalls.reduce((sum, recall) => sum + recall, 0) / languages.length));
  console.log('Exact sets:', exact, 'of', cases.length);
}

function evaluateLinks() {
  const counts = { total: 0, decidable: 0, abstained: 0, correct: 0, wrong: 0 };
  for (const { source, tool, schema, cases } of rows('links.jsonl')) {
    const field = source + 'Schema';
    const definition = parser.register({ name: tool, [field]: schema })[field];
    assert.ok(definition, tool);
    for (const { text, path, examples } of cases) {
      for (const { value, expected } of examples) {
        const observation = parser.observe(definition, value, { turn: 1, call: 'read' });
        assert.ok(observation, tool);
        const prediction = parser.match(text, observation);
        counts.total++;
        if (expected !== 'unknown') counts.decidable++;
        if (!prediction || !included(prediction.evidence)) counts.abstained++;
        else if (prediction.decision === expected && prediction.path === path) counts.correct++;
        else counts.wrong++;
      }
    }
  }
  assert.equal(counts.total, 192);
  console.log('Field matching:', counts);
}

evaluateText();
evaluateLinks();
