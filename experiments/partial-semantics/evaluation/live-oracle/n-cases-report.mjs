import { save } from './stats.mjs';

export function continuation(rows, dir) {
  const groups = new Map();
  for (const row of rows) {
    const { arm, model, split } = row;
    if (arm !== 'Ncontinued' && arm !== 'N3') continue;
    // Early interruption on the first SDK turn has no byTurn array.
    for (const [i, usage] of (row.byTurn ?? [row]).entries()) {
      const key = [model, split, arm, i].join('/');
      if (!groups.has(key))
        groups.set(key, {
          model,
          split,
          arm,
          turn: i + 1,
          started: 0,
          completed: 0,
          success: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          cached: 0,
          reasoning: 0,
          llmCalls: 0,
          toolCalls: 0,
        });
      const group = groups.get(key);
      group.started++;
      if (i + 1 < row.turns || row.status === 'completed') {
        group.completed++;
        if (i === 0 ? row.firstSuccess : row.nextSuccess) group.success++;
      }
      for (const k of ['inputTokens', 'outputTokens', 'cached', 'reasoning', 'llmCalls', 'toolCalls'])
        group[k] += usage[k];
      group.totalTokens += usage.inputTokens + usage.outputTokens;
    }
  }
  const report = [...groups.values()];
  save(dir, 'continued', report);
  return report;
}
