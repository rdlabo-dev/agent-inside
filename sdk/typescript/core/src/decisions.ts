import { loadTurn } from '#turn';
import { InvalidResponseDataError } from '@ai-sdk/provider';
import { tokenCounts } from './usage.js';
import type { Review, DecisionProvider, DecisionModel } from './types.js';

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
        const result = decisionResult(
          Array.isArray(answers) ? null : { answers },
          usage?.inputTokens,
          usage?.outputTokens,
        );
        // Normalization can discard truncation and collapse duplicate question names.
        if (verdict(response?.body) !== result.choice) result.choice = null;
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

export function decisionResult(body: unknown, input: unknown, output: unknown) {
  return { choice: verdict(body), ...tokenCounts(input, output) };
}

// Do not let JSON.stringify invoke a provider value's toJSON or drop an invalid field.
function scalar(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

function verdict(body: unknown) {
  if (!body || typeof body !== 'object' || !('answers' in body)) return null;
  const answers = body.answers;
  if (!answers || typeof answers !== 'object') return null;
  const list = Array.isArray(answers);
  const keys = list ? [] : Object.keys(answers);
  const entry = list ? answers[0] : (answers as Record<string, unknown>)[keys[0]];
  if (!entry || typeof entry !== 'object') return null;
  const truncated = 'truncated' in body ? body.truncated : undefined;
  const facts = {
    truncated: truncated === undefined ? false : scalar(truncated),
    count: list ? answers.length : keys.length,
    name: list ? scalar(entry.name) : keys[0],
    type: scalar(entry.type),
    choice: scalar(entry.choice),
    confidence: 'confidence' in entry ? scalar(entry.confidence) : undefined,
  };
  return loadTurn().review_choice(JSON.stringify(facts)) ?? null;
}
