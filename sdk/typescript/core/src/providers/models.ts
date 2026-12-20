import type { Tier } from '../types/provider.js';

export function modelTiers<Id extends string>(models: Id | Readonly<Record<Tier, Id>>) {
  const tiers = typeof models === 'string' ? { routine: models, reasoning: models, advanced: models } : models;
  const { routine, reasoning, advanced } = tiers;
  if ([routine, reasoning, advanced].some(id => typeof id !== 'string' || !id.trim()))
    throw new TypeError('Expected model IDs');
  return { routine, reasoning, advanced };
}
