import type { Tier } from '../types/provider.js';

export function modelTiers<Id extends string>(models: Id | Readonly<Record<Tier, Id>>) {
  return modelIds(typeof models === 'string' ? { routine: models, reasoning: models, advanced: models } : models);
}

export function modelIds<Id extends string>(tiers: Readonly<Record<Tier, Id>>) {
  const { routine, reasoning, advanced } = tiers;
  if ([routine, reasoning, advanced].some(id => typeof id !== 'string' || !id.trim()))
    throw new TypeError('Expected model IDs');
  return { routine, reasoning, advanced };
}
