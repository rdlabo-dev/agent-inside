import { type DecisionProvider, usage } from './decisions.js';

export function vercelDecisions(key: string): DecisionProvider {
  if (!key?.trim()) throw new TypeError('A Vercel AI Gateway API key is required');
  return async ({ state, questions: { review } }, signal) => {
    const { instructions, criteria } = review;
    const choices = Object.entries(criteria).map(([value, description]) => ({ value, description }));
    const response = await fetch('https://ai-gateway.vercel.sh/v1/decisions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key.trim(), 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: 'typesafe-ai/jev',
        input: JSON.stringify(state),
        questions: [{ name: 'review', type: 'choice', instructions, choices }],
      }),
    });
    if (!response.ok) throw new Error('Gateway decision failed');
    const data = await response.json();
    const answer = Array.isArray(data.answers) && data.answers.length === 1 ? data.answers[0] : undefined;
    return {
      answers: answer?.name === 'review' && !data.truncated ? { review: answer } : undefined,
      tokens: usage(data.usage?.input_tokens, data.usage?.output_tokens),
    };
  };
}
