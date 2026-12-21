import type { LanguageModelV4Prompt } from '@ai-sdk/provider';

export type Review = {
  instructions: string;
  messages: LanguageModelV4Prompt;
  criteria: Record<string, string>;
};
export type DecisionProvider = (
  input: Review,
  signal?: AbortSignal,
) => Promise<{ choice: string | null; tokens?: number }>;

// A decision service judges one proposal. Rust still owns the transition.
export function decisionInput(prompt: LanguageModelV4Prompt, answer: boolean): Review {
  const system = prompt[0];
  if (system.role !== 'system') throw new Error('Expected review instructions');
  const criteria: Record<string, string> = {
    accept: 'Matches the request and verified facts',
    intent: 'Wrong intent or false completion',
  };
  if (!answer) criteria.arguments = 'Missing or unsupported arguments';
  return { messages: prompt.slice(1), instructions: system.content, criteria };
}
