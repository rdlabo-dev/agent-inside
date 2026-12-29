// Exhaust every single change, including changes outside the required subgraph.
import { fileURLToPath } from 'node:url';
import { deletions } from './features.mjs';
import { projectionCases } from './live.mjs';
import { projections } from './challenge.mjs';

function* mutations({ query, items }) {
  yield ['control', [], { query, items }];
  for (const [atom, shorter] of deletions(query)) yield ['query', [atom], { query: shorter, items }];
  for (const [i, item] of items.entries()) {
    const change = edits => ({ query, items: items.with(i, { ...item, ...edits }) });
    for (const [atom, features] of deletions(item.features)) yield ['feature', [i, atom], change({ features })];
    for (const j of items.keys()) {
      if (i === j) continue;
      if (item.needs.includes(j)) {
        yield ['remove', [i, j], change({ needs: item.needs.filter(k => k !== j) })];
      } else {
        yield ['add', [i, j], change({ needs: [...item.needs, j] })];
      }
    }
  }
  const flip = i => items.length - 1 - i;
  const reversed = items.toReversed().map(item => ({ ...item, needs: item.needs.map(flip) }));
  yield ['reverse', [], { query, items: reversed }, flip];
}

export function* faults() {
  for (const { panel, suite, id, input, required } of projectionCases()) {
    for (const [fault, at, changed, original] of mutations(input)) {
      for (const [method, positions] of Object.entries(projections(changed, true))) {
        const kept = original ? positions.map(original) : positions;
        const lost = required.filter(i => !kept.includes(i));
        const extra = kept.filter(i => !required.includes(i));
        yield { panel, suite, id, fault, at, method, required, kept, lost, extra };
      }
    }
  }
}

export function summarizeFaults() {
  const result = {};
  for (const [fault, rows] of Map.groupBy(faults(), r => r.fault)) {
    const questions = group => new Set(group.map(r => [r.panel, r.suite, r.id].join('/'))).size;
    const methods = (result[fault] = {});
    for (const [method, group] of Map.groupBy(rows, r => r.method)) {
      const losses = group.filter(r => r.lost.length);
      methods[method] = {
        variants: group.length,
        questions: questions(group),
        lost: losses.length,
        affected: questions(losses),
        extra: group.filter(r => r.extra.length).length,
      };
    }
  }
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'audit') {
    for (const row of faults()) console.log(JSON.stringify(row));
  } else console.log(JSON.stringify(summarizeFaults(), null, 2));
}
