import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { prompts, score } from '../scope/probe.mjs';
import { read } from './relay.mjs';

export const design = new Map();
const counts = {};
for (const { id, group, gold } of prompts()) {
  const [lang, task, format, identity, order] = group.split('/');
  const state = counts[group] ?? 0;
  counts[group] = state + 1;
  const states = state.toString(3).padStart(3, '0').replaceAll('2', '?');
  const arm = [format, identity, order].join('-');
  design.set(id, { lang, task, states, arm, gold });
}

export function trials(path, panel) {
  const rows = read(path);
  const groups = Object.values(score(path));
  const scored = rows.map(row => {
    const { lang, task, states, arm, gold } = design.get(row.id);
    const value = row.answer.trim();
    const hold = value === 'U';
    const expectedHold = gold === 'U';
    return {
      ...row,
      model: 'gpt-6-luna',
      split: 'original-fixtures',
      panel,
      arm,
      baseline: 'text-name-base',
      caseId: [lang, task, states].join('/'),
      rep: 1,
      lang,
      domain: 'rooms',
      structure: task,
      task,
      success: value === gold,
      hold,
      expectedHold,
      unsupported: expectedHold && ['T', 'F'].includes(value),
      turns: 1,
      llmCalls: 1,
      toolCalls: 0,
      localMs: 0,
    };
  });
  const correct = groups.reduce((n, g) => n + g.correct + g.unknown, 0);
  if (correct !== scored.filter(r => r.success).length) throw Error('score mismatch');
  return scored;
}

// Each axis holds both other axes fixed. Cluster the translations together.
export function contrasts(rows) {
  const byKey = new Map(rows.map(r => [r.caseId + '/' + r.arm, r]));
  const comparisons = [];
  for (const [a, b] of [
    ['text', 'triples'],
    ['name', 'alias'],
    ['base', 'reversed'],
  ]) {
    for (const r of rows) {
      if (!r.arm.includes(a)) continue;
      const s = byKey.get(r.caseId + '/' + r.arm.replace(a, b));
      if (!s) continue;
      for (const t of [r, s])
        comparisons.push({
          ...t,
          caseId: r.caseId + '/' + r.arm,
          panel: r.panel + '/' + a + '-' + b,
          arm: t === r ? a : b,
          baseline: a,
        });
    }
  }
  return comparisons;
}

export function collect(dir) {
  const rows = [];
  for (const panel of ['original', 'localized']) {
    const path = join(dir, panel + '.jsonl');
    if (!existsSync(path)) continue;
    const data = trials(path, panel);
    rows.push(...data, ...contrasts(data));
    writeFileSync(join(dir, panel + '-score.json'), JSON.stringify(score(path)) + '\n');
  }
  return rows;
}
