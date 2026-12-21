import { createAgent } from '@agent-inside/core';
import { defineProvider, type ProviderOptions } from '@agent-inside/core/provider';

export const provider = defineProvider({
  models: 'local',
  capabilities: { local: { tools: true, maxOutputTokens: true } },
  decide: async () => undefined,
  generate: async () => ({ status: 'unavailable', tokens: 0 }),
});

const model = defineProvider({
  models: 'local',
  capabilities: { local: { tools: true, maxOutputTokens: true } },
  generate: async () => ({ status: 'unavailable', tokens: 0 }),
});
createAgent({ model });
// @ts-expect-error The root entry requires model.
createAgent({ provider });
// @ts-expect-error Connection settings belong on the provider.
createAgent({ model, models: { routine: 'local' } });
// @ts-expect-error Select the reviewer on the connection.
export const reviewed = createAgent({ model, reviewer: provider });

provider.models.routine satisfies 'local';
// @ts-expect-error providers are already bound to their model tiers
provider(provider.models);
export const connected = provider;
connected.transport satisfies import('@agent-inside/core/provider').StructuredTransport;

// A consumer can re-export inferred capabilities in its own declarations.
declare const options: ProviderOptions<'local'>;
export const capabilities = options.capabilities?.local;

defineProvider({ models: 'small', generate: options.generate, decide: 'judge' });
defineProvider({ models: 'small', generate: options.generate });
// @ts-expect-error An explicit capability map must cover every configured model.
defineProvider({ models: 'small', generate: options.generate, capabilities: {} });
