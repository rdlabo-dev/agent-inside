import type { DecisionProvider, StructuredTransport, Tier } from '../types/provider.js';

export function modelTiers<Id extends string>(models: Id | Readonly<Record<Tier, Id>>) {
  return modelIds(typeof models === 'string' ? { routine: models, reasoning: models, advanced: models } : models);
}

export function modelIds<Id extends string>(tiers: Readonly<Record<Tier, Id>>) {
  const { routine, reasoning, advanced } = tiers;
  if ([routine, reasoning, advanced].some(id => typeof id !== 'string' || !id.trim()))
    throw new TypeError('Expected model IDs');
  return { routine, reasoning, advanced };
}

/** Bind a transport to the provider's configured model tiers. */
export interface DirectProvider<Id extends string> {
  readonly models: Readonly<Record<Tier, Id>>;
  (selected: Record<Tier, string>): {
    /** Classify requests and review proposed responses. */
    decide: DecisionProvider;
    /** Send a structured query to the selected model and return its response and usage. */
    transport: StructuredTransport;
  };
}

export type Connection = ReturnType<DirectProvider<string>> & { limitedModels?: Record<Tier, string> };

// A provider default may skip routing. An explicit callback requests classification.
export const automaticClassification = Symbol('automatic classification');

export function directProvider<Id extends string>(
  models: Record<Tier, Id>,
  automatic: boolean,
  connect: (selected: Record<Tier, string>) => Connection,
): DirectProvider<Id> {
  return Object.assign(
    (selected: Record<Tier, string>) => ({ ...connect(selected), [automaticClassification]: automatic }),
    { models: Object.freeze(models) },
  );
}
