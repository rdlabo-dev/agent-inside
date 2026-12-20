// Evaluation fixtures can supply either ready models or a metered factory plus IDs.
import { createAgent } from '@agent-inside/core';

export function sdkOptions(provider, overrides) {
  if (!provider || !('models' in Object(provider) || 'decide' in Object(provider))) return { model: provider };
  const { models, media, reviewMedia } = provider;
  const ids = { ...models, ...overrides };
  const model = provider.model
    ? Object.fromEntries(Object.entries(ids).map(([tier, id]) => [tier, provider.model(id)]))
    : models;
  return { model, decide: provider.decide?.bind(provider), media, reviewMedia };
}

// A shared scenario chooses its connection before it receives the tool catalog.
export function scenarioAgent({ model, ...options }) {
  if (model && typeof model === 'object' && 'model' in model && !('transport' in model))
    return createAgent({ ...model, ...options });
  return createAgent({ model, ...options });
}
