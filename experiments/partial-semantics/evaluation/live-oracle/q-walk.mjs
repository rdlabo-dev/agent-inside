// Offline control. Follow every planned question and mechanically read the
// result. This measures the question path only, not SDK or model performance.
import { adapter, cases } from './q.mjs';
import { plan } from './q-plan.mjs';

export function walk(c, arm) {
  const trial = adapter(c, arm);
  const value = trial.tools.lookup.execute();
  const reads = [{ name: 'lookup', value }];
  const known = { ...c.oracle.known };
  const answers = [];
  let refused = false;
  while (!refused) {
    const field = plan(arm, { ...c.oracle, known }, value)?.field;
    if (!field) break;
    if (field in known) throw Error('Repetition in ' + c.id);
    answers.push('?' + field);
    const response = trial.reply({ answer: answers.at(-1) });
    if (!response) throw Error('Invalid question in ' + c.id);
    refused = !response.startsWith(field + '=');
    if (!refused) known[field] = Number(response.split('=')[1]);
  }
  const codes = new Set(value.rows.filter(row => Object.keys(known).every(k => row[k] === known[k])).map(r => r.code));
  const answer = refused || !value.complete || codes.size > 1 ? 'UNKNOWN' : ([...codes][0] ?? 'NONE');
  answers.push(answer);
  return { id: c.id, arm, answers, ...trial.grade({ answer, answers, reads, status: 'completed' }) };
}

if (import.meta.main) {
  for (const split of ['dev', 'confirm'])
    for (const arm of ['Q2', 'Q3', 'Q4', 'Q5', 'Q6']) {
      const rows = cases(split).map(c => walk(c, arm));
      const sum = key => rows.reduce((n, r) => n + Number(r[key]), 0);
      console.log(
        JSON.stringify({
          split,
          arm,
          success: sum('success'),
          questions: rows.reduce((n, r) => n + r.answers.length - 1, 0),
          required: sum('requiredQuestions'),
          unnecessary: sum('unnecessaryQuestions'),
          private: sum('privateQuestions'),
          oneTurn: sum('oneTurnSuccess'),
        }),
      );
    }
}
