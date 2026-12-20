import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { OpenRouter } from '@openrouter/sdk';
import { openRouterJev } from '@agent-inside/core/openrouter';
import { openAiModels } from './models.mjs';

/** Preset connection for the managed assistant: Jev and three generation tiers. */
export function openRouter(apiKey) {
  if (!apiKey?.trim()) throw new TypeError('An OpenRouter API key is required');
  const client = new OpenRouter({ apiKey });
  return {
    model: createOpenRouter({ apiKey }),
    decide: openRouterJev(client.alpha.decisions),
    models: openAiModels(),
  };
}
