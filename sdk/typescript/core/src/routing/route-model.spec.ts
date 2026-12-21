import { expect, it } from 'vitest';
import { runtime } from '../wasm.js';
import { routeForTurn } from './route-model.js';

const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };
it('uses the shared routine threshold and keeps auxiliary decisions', async () => {
  for (const [confidence, expected] of [
    [0.79, 'medium'],
    [0.8, 'small'],
  ] as const) {
    const classify = async () => ({ choice: 'routine' as const, confidence, metadata: 'stock' });
    const route = await routeForTurn(runtime().core, { models, classify }, 'Compare', true);
    expect(route.metadata).toBe('stock');
    expect(route.modelForAttempt(0)).toBe(expected);
  }
});

it('keeps an advanced classification on the highest tier across retries', async () => {
  const classify = async () => ({ choice: 'advanced' as const });
  const route = await routeForTurn(runtime().core, { models, classify }, 'stock', false);
  expect([0, 1].map(route.modelForAttempt)).toEqual(['large', 'large']);
});

it('keeps ineligible tiers out of retries', async () => {
  const route = await routeForTurn(runtime().core, { models, eligible: ['routine', 'advanced'] }, 'stock', false);
  expect([0, 1, 2].map(route.modelForAttempt)).toEqual(['small', 'large', 'large']);
});

it('does not coerce untrusted classifier scores to authorize the routine tier', async () => {
  async function classify() {
    return {
      choice: 'routine' as const,
      confidence: '1' as unknown as number,
    };
  }
  expect((await routeForTurn(runtime().core, { models, classify }, 'stock', false)).modelForAttempt(0)).toBe('medium');
});

it('observes the floor separately from availability and freezes retry order', async () => {
  const observed: string[] = [];
  const eligible: ('reasoning' | 'advanced')[] = ['reasoning', 'advanced'];
  const route = await routeForTurn(
    runtime().core,
    { models, eligible, onRoute: (floor, tier) => observed.push(floor, tier) },
    'stock',
    false,
  );
  eligible.pop();
  expect(observed).toEqual(['routine', 'reasoning']);
  expect([0, 1, Number.MAX_SAFE_INTEGER].map(route.modelForAttempt)).toEqual(['medium', 'large', 'large']);
  await expect(
    routeForTurn(runtime().core, { models, eligible: ['routine'], classify: async () => undefined }, 'stock', false),
  ).rejects.toThrow('No eligible model');
});
