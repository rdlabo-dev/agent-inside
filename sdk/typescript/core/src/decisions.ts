import type { LanguageModelV4 } from '@ai-sdk/provider';

type Review = {
  instructions: string;
  messages: Parameters<LanguageModelV4['doGenerate']>[0]['prompt'];
  criteria: Record<string, string>;
};
export type DecisionProvider = (
  input: Review,
  signal?: AbortSignal,
) => Promise<{ choice: string | null; tokens?: number }>;

export function jevInput({ messages, instructions, criteria }: Review) {
  return { state: { messages }, questions: { review: { type: 'choice' as const, instructions, criteria } } };
}

// A decision service judges one proposal. Rust still owns the transition.
export function decisionInput(prompt: Parameters<LanguageModelV4['doGenerate']>[0]['prompt'], answer: boolean): Review {
  const system = prompt[0];
  if (system.role !== 'system') throw new Error('Expected review instructions');
  const criteria: Record<string, string> = {
    accept: 'Matches the request and verified facts',
    intent: 'Wrong intent or false completion',
  };
  if (!answer) criteria.arguments = 'Missing or unsupported arguments';
  return { messages: prompt.slice(1), instructions: system.content, criteria };
}

export function verdict(answers: unknown) {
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

export function tokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function usage(...counts: unknown[]) {
  let total = 0;
  for (const count of counts) {
    if (!tokenCount(count)) return undefined;
    total += count;
  }
  return tokenCount(total) ? total : undefined;
}
