import { decisionResult, choiceInput } from './decisions.js';
import type { DecisionProvider } from './types.js';

// The caller owns the official client's credentials and transport.
/** Use an OpenRouter Decisions client for Jev reviews. */
export function openRouterJev(decisions: {
  create(
    input: { decisionsV1Request: ReturnType<typeof choiceInput> & { model: string } },
    options?: { signal: AbortSignal },
  ): Promise<{
    answers: unknown;
    truncated?: boolean;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}): DecisionProvider {
  return async (input, signal) => {
    const result = await decisions.create(
      { decisionsV1Request: { ...choiceInput(input), model: 'typesafe/jev-1.14' } },
      signal ? { signal } : undefined,
    );
    return decisionResult(
      Array.isArray(result.answers) ? null : result,
      result.usage?.inputTokens,
      result.usage?.outputTokens,
    );
  };
}
