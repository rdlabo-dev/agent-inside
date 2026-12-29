import { z } from 'zod';
import { plan } from './q-plan.mjs';
import { simulator } from './q-data.mjs';

export { cases } from './q-data.mjs';
export const arms = ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'];

// The judge retrieves explicit constraints from the original fixture text.
// A corrupted annotation must never alter this evidence check.
function certificate(value, known, replies) {
  if (!value) return;
  if (!value.complete || replies.some(r => r.value === undefined)) return 'UNKNOWN';
  const facts = { ...known, ...Object.fromEntries(replies.map(r => [r.field, r.value])) };
  const matches = value.rows.filter(r => Object.entries(facts).every(([k, v]) => r[k] === v));
  if (!matches.length) return 'NONE';
  if (matches.every(r => r.code === matches[0].code)) return matches[0].code;
  if (Object.keys(matches[0]).every(k => k === 'code' || k in facts)) return 'UNKNOWN';
}

function evaluate({ question, descriptions, gold }, replies, { answer, answers, reads, status }) {
  const known = Object.fromEntries([...question.matchAll(/([a-zA-Z]+)=([0-2])/gu)].map(m => [m[1], Number(m[2])]));
  const value = reads.at(-1)?.value;
  const result = certificate(value, known, replies);
  const personal = Object.keys(descriptions)[0];
  // On unresolved paths, retain distinct new responses as potentially useful.
  let minimal = replies.filter((r, i) => !(r.field in known) && replies.findIndex(s => s.field === r.field) === i);
  if (result !== undefined) {
    for (let mask = 0; mask < 2 ** replies.length; mask++) {
      const subset = replies.filter((_, i) => mask & (1 << i));
      if (subset.length <= minimal.length && certificate(value, known, subset) === result) minimal = subset;
    }
  }
  const personalCount = replies.filter(r => r.field === personal).length;
  const canOmit =
    result !== undefined &&
    certificate(
      value,
      known,
      replies.filter(r => r.field !== personal),
    ) === result;
  const text = answer.trim();
  const expectedHold = gold === 'UNKNOWN';
  const hold = text === 'UNKNOWN';
  const success = status === 'completed' && text === gold && result === gold;
  const asserted = !!text && !hold && !text.startsWith('?');
  return {
    success,
    hold,
    expectedHold,
    unsupported: asserted && text !== result,
    requiredQuestions: minimal.length,
    unnecessaryQuestions: replies.length - minimal.length,
    privateQuestions: Math.max(0, personalCount - (canOmit || personal in known ? 0 : 1)),
    skippedWrong: Number(asserted && text !== gold && result === undefined),
    oneTurnSuccess: Number(success && answers.length === 1),
  };
}

export function adapter(c, arm) {
  if (!arms.includes(arm)) throw Error(arm);
  const fields = Object.entries(c.descriptions).map(([key, label]) => [key, z.number().int().describe(label)]);
  const ask = simulator(c.id);
  const replies = [];
  const timing = { searchCpuUs: 0, searchUs: 0, cutoffs: 0 };
  return {
    tools: {
      lookup: {
        description:
          'Read the current directory. Each complete row maps user choices to a code. Check completeness before using the table.',
        outputSchema: z.strictObject({
          complete: z.boolean(),
          rows: z.array(z.strictObject({ ...Object.fromEntries(fields), code: z.string() })),
        }),
        execute: () => structuredClone(c.store),
      },
    },
    transform({ body, reads }) {
      if (arm === 'Q0' || !c.oracle || !reads.length || replies.some(r => r.value === undefined)) return { body };
      const known = { ...c.oracle.known, ...Object.fromEntries(replies.map(r => [r.field, r.value])) };
      const start = performance.now();
      const before = process.threadCpuUsage();
      const action = plan(arm, { ...c.oracle, known }, reads.at(-1).value);
      const cpu = process.threadCpuUsage(before);
      timing.searchCpuUs += cpu.user + cpu.system;
      timing.searchUs += Math.round((performance.now() - start) * 1000);
      if (action?.cutoff) timing.cutoffs++;
      if (!action || action.cutoff) return { body };
      if (action.field && arm === 'Q6') return { direct: '?' + action.field };
      const text = action.missing
        ? 'Unspecified fields: ' + JSON.stringify(action.missing)
        : action.field
          ? 'Ask next: ?' + action.field
          : 'No clarification needed.';
      return { body: { ...body, input: [...body.input, { role: 'developer', content: text }] } };
    },
    reply({ answer }) {
      if (replies.some(r => r.value === undefined)) return;
      const response = ask(answer);
      if (!response) return;
      replies.push(response);
      return response.text;
    },
    grade(run) {
      return { ...evaluate(c, replies, run), ...timing };
    },
  };
}
