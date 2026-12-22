import { decisionResult } from './decisions.js';
import type { DecisionProvider } from './types.js';

/** Use a Vercel AI Gateway key to review proposals. */
export function vercelDecisions(key: string): DecisionProvider {
  if (!key?.trim()) throw new TypeError('A Vercel AI Gateway API key is required');
  return async ({ messages, instructions, criteria }, signal) => {
    const choices = Object.entries(criteria).map(([value, description]) => ({ value, description }));
    const response = await fetch('https://ai-gateway.vercel.sh/v1/decisions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key.trim(), 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: 'typesafe-ai/jev',
        input: JSON.stringify({ messages }),
        questions: [{ name: 'review', type: 'choice', instructions, choices }],
      }),
    });
    if (!response.ok) throw new Error('Gateway decision failed');
    const data = await response.json();
    const answer = Array.isArray(data.answers) && data.answers.length === 1 ? data.answers[0] : undefined;
    return decisionResult(
      answer?.name === 'review' && !data.truncated ? { review: answer } : undefined,
      data.usage?.input_tokens,
      data.usage?.output_tokens,
    );
  };
}
