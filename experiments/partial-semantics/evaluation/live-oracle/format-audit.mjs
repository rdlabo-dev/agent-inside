// Post hoc sensitivity check. Never replace the strict grader.
import { design, trials } from './analyze-g1.mjs';
import { save } from './stats.mjs';
import { join } from 'node:path';

export function audit(rows) {
  const groups = new Map();
  for (const { panel, arm, lang, id, answer, success } of rows) {
    const format = arm.split('-')[0];
    const token = /^([TFU])(?=$|[\s\p{P}])/u.exec(answer.trim())?.[1];
    for (const language of ['all', lang]) {
      const key = [panel, format, language].join('/');
      if (!groups.has(key))
        groups.set(key, { panel, format, language, n: 0, strict: 0, invalid: 0, leading: 0, leadingOverclaim: 0 });
      const g = groups.get(key);
      const gold = design.get(id).gold;
      g.n++;
      if (success) g.strict++;
      if (!['T', 'F', 'U'].includes(answer.trim())) g.invalid++;
      if (token === gold) g.leading++;
      if (gold === 'U' && (token === 'F' || token === 'T')) g.leadingOverclaim++;
    }
  }
  return [...groups.values()];
}

if (import.meta.main) {
  const dir = process.argv[2];
  save(dir, 'format-audit', audit(['original', 'localized'].flatMap(p => trials(join(dir, p + '.jsonl'), p))));
}
