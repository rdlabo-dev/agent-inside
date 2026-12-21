import { type DecisionInput, type DecisionProvider, usage } from './decisions.js';

// The caller owns the official client's credentials and transport.
export function openRouterJev(decisions: {
  create(
    input: { decisionsV1Request: DecisionInput & { model: string } },
    options?: { signal: AbortSignal },
  ): Promise<{
    answers: unknown;
    truncated?: boolean;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}): DecisionProvider {
  return async (input, signal) => {
    const result = await decisions.create(
      { decisionsV1Request: { ...input, model: 'typesafe/jev-1.14' } },
      signal ? { signal } : undefined,
    );
    return {
      answers: result.truncated ? undefined : result.answers,
      tokens: usage(result.usage?.inputTokens, result.usage?.outputTokens),
    };
  };
}
