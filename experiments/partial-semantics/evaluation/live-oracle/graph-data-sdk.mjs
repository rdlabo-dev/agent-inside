import { z } from 'zod';
import { grade } from './graph-data.mjs';
import { represent } from './graph-forms.mjs';

// Same tool contract and first SDK request for every arm. Render only on execution.
const formats = { G70: 'G24a', G71: 'G24', G72: 'G20' };
export const arms = Object.keys(formats);

export function adapter(c, arm) {
  if (!arms.includes(arm)) throw Error('Unknown G7 arm');
  return {
    tools: {
      readFacts: {
        description: 'Read the current records for this question.',
        outputSchema: z.strictObject({ records: z.string() }),
        execute() {
          const { lang, store, oracle } = c;
          return { records: represent({ lang, store, oracle }, formats[arm]) };
        },
      },
    },
    grade({ answer, reads, status }) {
      const score = grade(c, answer);
      const observed = reads.some(r => r.name === 'readFacts');
      return {
        ...score,
        observed,
        success: score.success && observed && status === 'completed',
        unsupported: score.unsupported || (!observed && !score.hold && !score.invalid),
      };
    },
  };
}
