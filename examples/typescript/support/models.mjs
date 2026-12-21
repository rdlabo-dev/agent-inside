// Gateways qualify the model with its provider. Workers adds the prefix at dispatch.
export function openAiModels(prefix = 'openai/') {
  return {
    routine: prefix + 'gpt-6-luna',
    reasoning: prefix + 'gpt-6.1-terra',
    advanced: prefix + 'gpt-6.3-astra',
  };
}

export function sdkOptions(provider, overrides) {
  if (!provider || !('models' in Object(provider) || 'decide' in Object(provider))) return { model: provider };
  if (!provider.models && provider.model) return provider;
  const { models, media, reviewMedia } = provider;
  const ids = { ...models, ...overrides };
  const model = provider.model
    ? Object.fromEntries(Object.entries(ids).map(([tier, id]) => [tier, provider.model(id)]))
    : models;
  return { model, decide: provider.decide?.bind(provider), media, reviewMedia };
}
