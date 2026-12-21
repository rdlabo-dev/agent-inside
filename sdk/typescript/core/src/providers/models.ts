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

export type Connection = Pick<DirectProvider<string>, 'decide' | 'transport'> & {
  limitedModels?: Record<Tier, string>;
};

/** A connection ready to use with the configured model tiers. */
export interface DirectProvider<Id extends string> {
  readonly models: Readonly<Record<Tier, Id>>;
  /** Classify requests and review proposed responses. */
  readonly decide: DecisionProvider;
  /** Send a structured query to the selected model and return its response and usage. */
  readonly transport: StructuredTransport;
}

// A provider default may skip routing. An explicit callback requests classification.
export const automaticClassification = Symbol('automatic classification');

export function directProvider<Id extends string>(
  models: Record<Tier, Id>,
  automatic: boolean,
  connection: Connection,
): DirectProvider<Id> {
  return Object.freeze({ models: Object.freeze(models), ...connection, [automaticClassification]: automatic });
}
