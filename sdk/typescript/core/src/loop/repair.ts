import prompts, { reviews } from './prompts.js';

// The reviewer selects a bounded correction, never a new capability.
export type Repair = 'retry' | 'arguments' | 'lookup' | 'clarify' | 'blocked';
export const repairs: Record<Repair, string> = prompts.repairs;

// A verdict identifies a defect in the current proposal. Generation instructions
// describe the next step and must never double as classification criteria.
export type ReviewKind = keyof typeof reviews;
export function reviewQuestion(kind: ReviewKind, read = false) {
  const question = reviews[kind];
  return {
    ...question,
    instructions: read ? prompts.read : question.instructions,
    criteria: { ...question.criteria },
  };
}
