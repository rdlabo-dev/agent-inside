import {
  InvalidResponseDataError,
  type Experimental_DecisionModelV4,
  type LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import { usage } from './usage.js';

export type Review = {
  instructions: string;
  messages: LanguageModelV4Prompt;
  criteria: Record<string, string>;
};
export type DecisionProvider = (
  input: Review,
  signal?: AbortSignal,
) => Promise<{ choice: string | null; tokens?: number }>;

export type DecisionModel = Experimental_DecisionModelV4;

// Normalization can discard truncation and collapse duplicate question names.
function originalChoice(body: unknown) {
  if (!body || typeof body !== 'object' || !('answers' in body)) return null;
  if ('truncated' in body && body.truncated !== false) return null;
  const { answers } = body;
  if (!Array.isArray(answers)) return verdict(answers);
  if (answers.length !== 1 || answers[0]?.name !== 'review') return null;
  return verdict({ review: answers[0] });
}

export function prepareDecision(provider: DecisionProvider | DecisionModel, review: Review) {
  if (typeof provider === 'function')
    return { input: review, send: (signal?: AbortSignal) => provider(review, signal) };
  if (!provider.supportedQuestionTypes.includes('choice')) return null;
  const { state, questions } = choiceInput(review);
  const input = { state: [{ type: 'text' as const, text: JSON.stringify(state) }], questions };
  return {
    input,
    async send(abortSignal?: AbortSignal) {
      try {
        const { answers, usage, response } = await provider.doDecide({ ...input, abortSignal });
        const result = decisionResult(answers, usage?.inputTokens, usage?.outputTokens);
        if (originalChoice(response?.body) !== result.choice) result.choice = null;
        return result;
      } catch (error) {
        if (InvalidResponseDataError.isInstance(error)) return { choice: null, tokens: undefined };
        throw error;
      }
    },
  };
}

export function choiceInput({ messages, instructions, criteria }: Review) {
  return { state: { messages }, questions: { review: { type: 'choice' as const, instructions, criteria } } };
}

export function decisionResult(answers: unknown, input: unknown, output: unknown) {
  return { choice: verdict(answers), tokens: usage(input, output) };
}

function verdict(answers: unknown) {
  if (!answers || typeof answers !== 'object' || Object.keys(answers).length !== 1 || !('review' in answers))
    return null;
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
