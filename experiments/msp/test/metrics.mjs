import assert from 'node:assert/strict';
import { parse, verify } from './shared.mjs';
function metrics(total) {
  const [tp, fp, fn] = total;
  return { tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
}

export function summarize(cases) {
  const byLanguage = {},
    byRelation = {},
    total = [0, 0, 0],
    errors = [];
  let exact = 0,
    nodes = 0;
  for (const [lang, text, facts, id] of cases) {
    const graph = parse(text);
    verify(text, graph);
    assert.deepEqual(parse(text), graph);
    nodes += graph.nodes.length;
    const expected = new Map(facts.map(f => [JSON.stringify(f), f]));
    assert.equal(expected.size, facts.length);
    const extra = [];
    function count(rel, i) {
      (byLanguage[lang] ??= [0, 0, 0])[i]++;
      (byRelation[rel] ??= [0, 0, 0])[i]++;
      total[i]++;
    }
    byLanguage[lang] ??= [0, 0, 0];
    for (const { relation, from, to } of graph.edges) {
      const key = JSON.stringify([relation, graph.nodes[from].span, graph.nodes[to].span]);
      if (expected.delete(key)) count(relation, 0);
      else {
        count(relation, 1);
        extra.push([relation, graph.nodes[from].span, graph.nodes[to].span]);
      }
    }
    for (const [rel] of expected.values()) count(rel, 2);
    if (extra.length || expected.size) errors.push({ lang, id, extra, missing: [...expected.values()] });
    else exact++;
  }
  const scores = grouped => Object.fromEntries(Object.entries(grouped).map(([k, v]) => [k, metrics(v)]));
  return {
    cases: cases.length,
    nodes,
    exact,
    total: metrics(total),
    byLanguage: scores(byLanguage),
    byRelation: scores(byRelation),
    errors,
  };
}
