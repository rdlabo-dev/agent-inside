import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { atoms, cases, classify, covers, evaluate, rank, unique } from './run.mjs';

export function* deletions(features) {
  const parts = atoms(features);
  for (const [index, atom] of parts.entries()) {
    yield [atom, parts.toSpliced(index, 1).join(' ')];
  }
}

function* omissions(input) {
  for (const [side, value] of Object.entries(input)) {
    if (typeof value === 'string') {
      for (const [atom, text] of deletions(value)) yield { side, atom, input: { ...input, [side]: text } };
    }
  }
  for (const [index, item] of (input.items ?? []).entries()) {
    for (const [atom, text] of deletions(item)) {
      yield { side: 'items', index, atom, input: { ...input, items: input.items.with(index, text) } };
    }
  }
}

function* otherCases() {
  for (const extra of [false, true]) {
    for (const row of cases(extra)) {
      if (row.input.right !== undefined || typeof row.input.items[0] === 'string') yield row;
    }
  }
}

export function* featureLoss() {
  for (const { panel, suite, id, input, expected } of otherCases()) {
    for (const edit of omissions(input)) {
      const outcomes = {};
      const { flatScore: _flat, typedScore: _typed, ...answers } = evaluate(suite, edit.input, false);
      for (const [method, answer] of Object.entries(answers)) outcomes[method] = classify(expected, answer);
      yield { panel, suite, id, ...edit, expected, answers, outcomes };
    }
  }
}

export function* ordering() {
  for (const { panel, suite, id, input, expected } of otherCases()) {
    if (!input.items) continue;
    const { query, items } = input;
    const source = [...items.keys()];
    const ranked = reverse => rank(query, items, true, reverse).map(r => r.id);
    const orders = { source, reverse: source.toReversed(), cosine: ranked(false), cosineReverse: ranked(true) };
    const exhaustive = evaluate(suite, input, false).direct;
    for (const [method, order] of Object.entries(orders)) {
      const hits = [];
      let checks = 0;
      for (const i of order) {
        checks++;
        if (covers(query, items[i])) hits.push(i);
        if (hits.length === 2) break;
      }
      const answer = unique(hits);
      assert.equal(answer, exhaustive);
      yield {
        panel,
        suite,
        id,
        method,
        order,
        checks,
        scores: method.startsWith('cosine') ? items.length : 0,
        answer,
        expected,
      };
    }
  }
}

export function summary() {
  const loss = {};
  for (const { suite, side, expected, answers, outcomes } of featureLoss()) {
    const group = (loss[suite] ??= {});
    const results = (group[side] ??= {});
    for (const [method, outcome] of Object.entries(outcomes)) {
      const row = (results[method] ??= { n: 0, exact: 0, wins: 0, losses: 0 });
      row.n++;
      row[outcome] = (row[outcome] ?? 0) + 1;
      if (answers[method] === expected) {
        row.exact++;
        if (answers.direct !== expected) row.wins++;
      } else if (answers.direct === expected) row.losses++;
    }
  }
  const orders = {};
  for (const { suite, method, checks, scores, order } of ordering()) {
    const group = (orders[suite] ??= {});
    const row = (group[method] ??= { n: 0, available: 0, checks: 0, scores: 0 });
    row.n++;
    row.available += order.length;
    row.checks += checks;
    row.scores += scores;
  }
  return { loss, orders };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'audit') {
    for (const row of featureLoss()) console.log(JSON.stringify(row));
  } else if (process.argv[2] === 'ordering') {
    for (const row of ordering()) console.log(JSON.stringify(row));
  } else console.log(JSON.stringify(summary(), null, 2));
}
