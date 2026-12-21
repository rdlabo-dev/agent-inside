import { directProvider, modelTiers, type DirectProvider } from './providers/models.js';
import { modelDecisions } from './routing/model-decisions.js';
import type { DecisionProvider, StructuredTransport, Tier } from './types/provider.js';
export type { DecisionProvider, StructuredTransport, DirectProvider };

/** Tool support and output limits for a model. */
type ModelCapabilities = {
  readonly tools: boolean;
  readonly maxOutputTokens: boolean;
};

/** Model identifiers, capabilities and callbacks for a direct provider. */
export interface ProviderOptions<Id extends string> {
  readonly models: Id | Readonly<Record<Tier, Id>>;
  /** Defaults to tool support without a guaranteed output cap. */
  readonly capabilities?: Readonly<Record<NoInfer<Id>, ModelCapabilities>>;
  /** Send a structured query to the selected model and return its response and usage. */
  readonly generate: StructuredTransport;
  /** Classify requests and review proposals. By default the agent uses the generation transport. */
  readonly decide?: DecisionProvider | string;
}

/** Connect a model service to the built-in reviewed tool loop. */
export function defineProvider<const Id extends string>(options: ProviderOptions<Id>): DirectProvider<Id> {
  const { models, capabilities, decide, generate } = options;
  if (
    (decide !== undefined && typeof decide !== 'function' && (typeof decide !== 'string' || !decide.trim())) ||
    typeof generate !== 'function'
  )
    throw new TypeError('Expected provider functions');
  if ('jev' in options || 'reviewer' in options) throw new TypeError('Use decide for review');
  const configured = modelTiers(models);
  type Selection = { id: Id; limited?: Id };
  // Even a text-only answer uses a terminal tool. Promote unsupported tiers
  // before routing so price, retries and summaries see the same candidates.
  function select(id: Id, higher?: Selection): Selection {
    if (capabilities !== undefined && !Object.hasOwn(capabilities, id))
      throw new TypeError('Missing model capabilities');
    const model = capabilities === undefined ? { tools: true, maxOutputTokens: false } : capabilities[id];
    if (typeof model?.tools !== 'boolean' || typeof model.maxOutputTokens !== 'boolean')
      throw new TypeError('Invalid model capabilities');
    if (model.tools) return { id, limited: model.maxOutputTokens ? id : higher?.limited };
    if (!higher) throw new TypeError('The highest tier must support tool calls');
    return higher;
  }
  const advanced = select(configured.advanced);
  const reasoning = select(configured.reasoning, advanced);
  const routine = select(configured.routine, reasoning);
  const selected = { routine: routine.id, reasoning: reasoning.id, advanced: advanced.id };
  const limitedModels =
    advanced.limited && reasoning.limited && routine.limited
      ? Object.freeze({ routine: routine.limited, reasoning: reasoning.limited, advanced: advanced.limited })
      : undefined;
  return directProvider(selected, typeof decide !== 'function', {
    decide: typeof decide === 'function' ? decide : modelDecisions(generate, decide ?? routine.id),
    transport: generate,
    ...(limitedModels && { limitedModels }),
  });
}
export type { Provider } from './agent/create.js';
