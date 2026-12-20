import { createGateway } from 'ai';
import { vercelDecisions } from './decisions.mjs';
import { openAiModels } from './models.mjs';

/** Vercel AI Gateway with Jev decisions and three tool-calling model tiers. */
export function vercelGateway(apiKey) {
  if (!apiKey?.trim()) throw new TypeError('A Vercel AI Gateway API key is required');
  const key = apiKey.trim();
  return {
    model: createGateway({ apiKey: key }),
    decide: vercelDecisions(key),
    models: openAiModels(),
  };
}
