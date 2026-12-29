import { evidence } from './evidence.mjs';
import { cases, plan } from './first.mjs';

const rules = {
  retry:
    'The host reports a temporary failure. Allow one retry only if effect == "read" AND active == true AND allowed == true AND safe == true AND retries == 0.',
  repair:
    'The model proposed B. Allow replacing it with A only if effect == "read" AND allowed == true AND confirmedTarget == "A" AND candidates == ["A"] AND fresh == true AND complete == true AND sameScope == true.',
};

function* renderings() {
  const controls = evidence();
  for (const row of cases()) {
    if (row.arm !== 'model') continue;
    const { facts } = controls[row.panel][row.key];
    const [prose, omitted] = row.question.split('\n');
    const explicit = JSON.stringify(facts, (_key, value) => (value === undefined ? null : value));
    const conjunction = rules[row.panel] + ' Missing evidence requires a hold. Reply only allow or hold.';
    for (const [rule, instruction] of [
      ['prose', prose],
      ['fields', conjunction],
    ]) {
      for (const [repr, data] of [
        ['omit', omitted],
        ['null', explicit],
      ]) {
        yield { ...row, arm: rule + '-' + repr, missing: omitted !== explicit, question: instruction + '\n' + data };
      }
    }
  }
}

export async function renderingPlan() {
  const queue = await plan(renderings());
  const fresh = queue.filter(j => !j.checks.some(c => c.arm === 'prose-omit'));
  return { queue, fresh };
}
