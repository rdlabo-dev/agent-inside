import { type DecisionProvider, usage, verdict, jevInput } from './decisions.js';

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
    return {
      choice: result.truncated ? null : verdict(result.answers),
      tokens: usage(result.usage?.inputTokens, result.usage?.outputTokens),
    };
  };
}
