import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { OpenRouter } from '@openrouter/sdk';
import { openRouterJev } from './decisions.js';
import type { PresetProvider } from '../ai-sdk/managed.js';
import { openAiModels } from '../models.js';

/** Preset connection for the managed assistant: Jev and three generation tiers. */
export function openRouter(apiKey: string): PresetProvider {
  if (!apiKey?.trim()) throw new TypeError('An OpenRouter API key is required');
  const client = new OpenRouter({ apiKey });
  return {
    model: createOpenRouter({ apiKey }),
    jev: openRouterJev(client.alpha.decisions),
    models: openAiModels(),
  };
}

export { openRouterJev } from './decisions.js';
