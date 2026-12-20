import type { LanguageModel } from 'ai';
import { aiSdkDecisions } from './decisions.js';
import type { Definition } from '../../agent/create.js';
import { connectModel, type AdapterModel, type AdapterSettings } from '../../types/runtime.js';
import { managedRuntime, type ModelProvider, type AssistantProvider, type PresetProvider } from './managed.js';
import type { ManagedEntry } from './registry.js';

type Tiers = PresetProvider['models'];

/** A configured AI SDK connection for model selection and generation. */
export interface AiSdkConnection extends AdapterModel {
  readonly [connectModel]: (settings: AdapterSettings) => unknown;
}

// The adapter supplies the additional tool types only when this entry is imported.
declare module '../../agent/create.js' {
  interface ModelOptions<C extends object, N extends string> {
    sdk: Definition<AiSdkConnection, C, N, ManagedEntry<C>>;
  }
}

/** Connect a single model, a tier map with its classifier, or a provider resolving model ids. */
export function aiSdk(model: LanguageModel): AiSdkConnection;
export function aiSdk(provider: ModelProvider): AiSdkConnection;
export function aiSdk(provider: PresetProvider, models?: Partial<Tiers>): AiSdkConnection;
export function aiSdk(provider: AssistantProvider, models: Tiers): AiSdkConnection;
export function aiSdk(model: LanguageModel | ModelProvider | AssistantProvider, models?: Partial<Tiers>) {
  const supplied = model && typeof model === 'object' && 'jev' in model;
  if (!supplied && models !== undefined) throw new TypeError('A single model supplies its own tiers');
  const provider = supplied
    ? model
    : {
        models: { routine: model, reasoning: model, advanced: model },
        jev: aiSdkDecisions(model),
      };
  return {
    [connectModel](settings: AdapterSettings) {
      return managedRuntime({ ...settings, provider, models }, !supplied);
    },
  };
}
