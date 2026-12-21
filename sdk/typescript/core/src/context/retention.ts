import { policy, policyText } from '../wasm.js';
import limits from '../loop/policy.js';
import prompts from '../loop/prompts.js';
import type { Memory } from './compaction.js';
import { readChoice } from '../routing/classifier.js';
import type { ChoiceQuestion } from '../types/provider.js';

// Only server-packed exchanges have trusted speaker boundaries. Arbitrary transcript
// projections must never be reinterpreted as user statements by inspecting their JSON.
export const batchSources = new WeakMap<NonNullable<Memory['batch']>, string[]>();

export function retention(memory: Memory) {
  const users = batchSources.get(memory.batch!);
  const statements = [...(memory.checkpoint?.constraints ?? [])];
  return {
    statements,
    review(turns: readonly string[], first: number) {
      const questions: Record<string, ChoiceQuestion> = {};
      const candidates = new Map<string, string>();
      if (users)
        for (const index of turns.keys()) {
          const key = 'retain_' + index;
          candidates.set(key, users[first + index]!);
          questions[key] = {
            type: 'choice',
            instructions: prompts.handoff.retain.replace('{index}', String(index)),
            criteria: {
              keep: prompts.handoff.keep,
              skip: prompts.handoff.skip,
            },
          };
        }
      return {
        questions,
        select(answers: unknown) {
          const selected: string[] = [];
          for (const [key, text] of candidates) {
            // Never copy a whole oversized source into Wasm for each fragment.
            if (
              text.length <= limits.maxStatementLength * 2 &&
              readChoice(answers, key, questions[key]!)?.choice === 'keep'
            )
              selected.push(text);
          }
          if (!selected.length) return true;
          const core = policy(JSON.stringify([statements, selected]));
          const retained = policyText(core, core.retain_statements());
          if (!retained) return false;
          statements.splice(0, statements.length, ...JSON.parse(retained));
          return true;
        },
      };
    },
  };
}
