import policy from '../../loop/policy.js';
import type { LanguageModel } from 'ai';
import { checkKeys } from '../../utils/options.js';

import type { ToolOperation } from '../../tools/registry.js';
import type { MediaRule, ModelFacts } from '../../types/runtime.js';
import type { DecisionProvider, Tier } from '../../types/provider.js';
import type { AssistantToolSpec } from './projections.js';

// Only the model boundary is structural. Direct clients can emit declarations
// without installing the optional AI SDK, its provider packages or Node types.
type Model =
  | string
  | {
      readonly specificationVersion: 'v2' | 'v3' | 'v4';
      readonly provider: string;
      readonly modelId: string;
      doGenerate: (...args: never[]) => unknown;
      doStream: (...args: never[]) => unknown;
    };
type ManagedEntry<C extends object> =
  ToolOperation<C> | AssistantToolSpec | { type: 'provider'; isProviderExecuted: true; id: string; args: object };
type Judge = Model | DecisionProvider;
export type Models = Readonly<Record<Tier, Model>>;
export type SdkSettings = ModelFacts & {
  /** One model or a complete set of routing tiers. */
  model: Model | Models;
  /** Defaults to the routine model. A callback requests explicit classification. */
  decide?: Judge;
  media?: Readonly<Record<string, MediaRule>>;
  /** Only this opt-in reviewer receives original attachments. */
  reviewMedia?: MediaRule & { decide: Judge };
};

export type SdkOptions<C extends object = object, N extends string = string> = SdkSettings &
  (object extends C ? { tools?: Record<N, ManagedEntry<C>> } : { tools: Record<N, ManagedEntry<C>> });

function languageModel(value: unknown): value is Model {
  return typeof value === 'string'
    ? !!value.trim()
    : !!value && typeof value === 'object' && 'doGenerate' in value && typeof value.doGenerate === 'function';
}

export function tiers(model: SdkSettings['model']): Models {
  if (languageModel(model)) return { routine: model, reasoning: model, advanced: model };
  checkKeys(model, policy.tiers, 'model tiers');
  const { routine, reasoning, advanced } = model;
  const models = { routine, reasoning, advanced };
  for (const [tier, value] of Object.entries(models))
    if (!languageModel(value)) throw new TypeError('Missing or invalid model for ' + tier);
  return models;
}

export function decision(value: Judge): DecisionProvider {
  if (typeof value === 'function' && !('models' in value)) return value;
  if (!languageModel(value)) throw new TypeError('Expected a decision model or function');
  let adapter: DecisionProvider | undefined;
  return async (input, signal) => {
    if (!adapter) {
      const { aiSdkDecisions } = await import('./decisions.js');
      adapter ??= aiSdkDecisions(value as LanguageModel);
    }
    return adapter(input, signal);
  };
}
