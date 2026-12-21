import type { LanguageModelV4 } from '@ai-sdk/provider';

type Choice = { type: 'choice'; instructions: string; criteria: Record<string, string> };
export type DecisionInput = { state: Record<string, unknown>; questions: { review: Choice } };
export type DecisionProvider = (
  input: DecisionInput,
  signal?: AbortSignal,
) => Promise<{ answers: unknown; tokens?: number }>;

// A decision service judges one proposal. Rust still owns the transition.
export function decisionInput(
  prompt: Parameters<LanguageModelV4['doGenerate']>[0]['prompt'],
  answer: boolean,
): DecisionInput {
  const system = prompt[0];
  if (system.role !== 'system') throw new Error('Expected review instructions');
  const criteria: Record<string, string> = {
    accept: 'Matches the request and verified facts',
    intent: 'Wrong intent or false completion',
  };
  if (!answer) criteria.arguments = 'Missing or unsupported arguments';
  return {
    state: { messages: prompt.slice(1) },
    questions: { review: { type: 'choice', instructions: system.content, criteria } },
  };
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

export function usage(input: unknown, output: unknown) {
  return tokenCount(input) && tokenCount(output) && tokenCount(input + output) ? input + output : undefined;
}
