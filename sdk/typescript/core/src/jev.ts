import type { Review } from './decisions.js';
import { usage } from './usage.js';

export function jevInput({ messages, instructions, criteria }: Review) {
  return { state: { messages }, questions: { review: { type: 'choice' as const, instructions, criteria } } };
}

export function decisionResult(answers: unknown, input: unknown, output: unknown) {
  return { choice: verdict(answers), tokens: usage(input, output) };
}

function verdict(answers: unknown) {
  if (!answers || typeof answers !== 'object' || !('review' in answers)) return null;
  const entry = answers.review;
  if (!entry || typeof entry !== 'object' || !('type' in entry) || entry.type !== 'choice' || !('choice' in entry))
    return null;
  if (
    'confidence' in entry &&
    (typeof entry.confidence !== 'number' ||
      !Number.isFinite(entry.confidence) ||
      entry.confidence < 0 ||
      entry.confidence > 1)
  )
    return null;
  return typeof entry.choice === 'string' ? entry.choice : null;
}
