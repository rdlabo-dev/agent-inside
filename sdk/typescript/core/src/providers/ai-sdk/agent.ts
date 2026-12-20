import type { LanguageModel } from 'ai';
import { checkKeys, type ExactKeys } from '../../utils/options.js';
import { aiSdkDecisions } from './decisions.js';
import { assembleAgent, type AgentOf } from '../../agent/assemble.js';
import type { ModelFacts } from '../../types/runtime.js';
import type { DecisionProvider, Tier } from '../../types/provider.js';
import { managedRuntime } from './managed.js';
import type { ManagedEntry } from './registry.js';
import type { MediaReviewer, MediaSupport } from './media.js';

type ToolOptions<O> = O extends { tools: infer T } ? { tools: T } : object;
type Judge = LanguageModel | DecisionProvider;
type Models = Readonly<Record<Tier, LanguageModel>>;
type Settings = ModelFacts & {
  /** One tool-calling model or a complete set of model tiers. */
  model: LanguageModel | Models;
  /** Defaults to the routine model. A callback requests explicit classification. */
  decide?: Judge;
  media?: MediaSupport;
  /** Only this opt-in reviewer receives original attachments. */
  reviewMedia?: Omit<MediaReviewer, 'decide'> & { decide: Judge };
};

/** AI SDK generation, review and named tools for one agent. */
export type AgentOptions<C extends object = object, N extends string = string> = Settings &
  (object extends C ? { tools?: Record<N, ManagedEntry<C>> } : { tools: Record<N, ManagedEntry<C>> });

function languageModel(value: unknown): value is LanguageModel {
  return typeof value === 'string'
    ? !!value.trim()
    : !!value && typeof value === 'object' && 'doGenerate' in value && typeof value.doGenerate === 'function';
}

function tiers(model: Settings['model']): Models {
  if (languageModel(model)) return { routine: model, reasoning: model, advanced: model };
  checkKeys(model, ['routine', 'reasoning', 'advanced'], 'model tiers');
  const { routine, reasoning, advanced } = model;
  for (const [tier, value] of Object.entries({ routine, reasoning, advanced }))
    if (!languageModel(value)) throw new TypeError('Missing or invalid model for ' + tier);
  return { routine, reasoning, advanced };
}

function decision(value: Judge): DecisionProvider {
  if (typeof value === 'function' && !('models' in value)) return value;
  if (!languageModel(value)) throw new TypeError('Expected a decision model or function');
  return aiSdkDecisions(value);
}

/** Create an agent with an AI SDK model and optional independent decisions. */
export function createAgent<const O extends Settings & { tools?: object }>(
  input: O &
    (object extends O['tools'] ? unknown : O extends AgentOptions | AgentOptions<never> ? unknown : never) &
    ExactKeys<O, AgentOptions> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): AgentOf<ToolOptions<O>> {
  checkKeys(input, ['model', 'decide', 'media', 'reviewMedia', 'modelInputBytes', 'tools'], 'AI SDK agent');
  const { model, decide, media, reviewMedia, modelInputBytes, tools } = input;
  const models = tiers(model);
  const provider = {
    models,
    media,
    decide: decision(decide === undefined ? models.routine : decide),
    reviewMedia:
      reviewMedia === undefined
        ? undefined
        : { mediaTypes: reviewMedia.mediaTypes, maxBytes: reviewMedia.maxBytes, decide: decision(reviewMedia.decide) },
  };
  return assembleAgent<ToolOptions<O>>(tools, entries =>
    managedRuntime({ tools: entries, provider, modelInputBytes }, typeof decide !== 'function'),
  );
}
