import type { DecisionProvider } from './decisions.js';
import { decisionResult, jevInput } from './jev.js';

// The caller owns the official client's credentials and transport.
export function openRouterJev(decisions: {
  create(
    input: { decisionsV1Request: ReturnType<typeof jevInput> & { model: string } },
    options?: { signal: AbortSignal },
  ): Promise<{
    answers: unknown;
    truncated?: boolean;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}): DecisionProvider {
  return async (input, signal) => {
    const result = await decisions.create(
      { decisionsV1Request: { ...jevInput(input), model: 'typesafe/jev-1.14' } },
      signal ? { signal } : undefined,
    );
    return decisionResult(
      result.truncated ? undefined : result.answers,
      result.usage?.inputTokens,
      result.usage?.outputTokens,
    );
  };
}
