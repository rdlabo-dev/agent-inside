import { expect, it } from 'vitest';
import { runtime } from '../wasm.js';
import { routeForTurn } from './route-model.js';

const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };
const context = { hasPriorContext: false };

it('uses classifier confidence independently of wording and keeps auxiliary decisions', async () => {
  const policy = {
    models,
    classify: async () => ({ choice: 'routine' as const, confidence: 0.8, tokens: 7, metadata: 'stock' }),
  };
  const route = await routeForTurn(runtime().core, policy, 'stock', context);
  expect(route).toMatchObject({ tier: 'routine', metadata: 'stock', tokens: 7 });
  expect([0, 1, 2, 3].map(route.modelForAttempt)).toEqual(['small', 'medium', 'large', 'large']);
  for (const question of ['Compare', 'The ３rd of next month', '1kg equivalent to 2g']) {
    expect((await routeForTurn(runtime().core, policy, question, context)).tier).toBe('routine');
  }
  expect((await routeForTurn(runtime().core, policy, 'Correction', context)).tier).toBe('routine');
  expect((await routeForTurn(runtime().core, policy, 'Correction', { hasPriorContext: true })).tier).toBe('routine');
  expect((await routeForTurn(runtime().core, { ...policy, minConfidence: 0.9 }, 'stock', context)).tier).toBe(
    'reasoning',
  );
  expect((await routeForTurn(runtime().core, policy, 'stock', { ...context, needsReasoning: true })).tier).toBe(
    'reasoning',
  );
});

it('distinguishes bypass, uncertain classification and explicit escalation', async () => {
  expect((await routeForTurn(runtime().core, { models }, 'stock', context)).tier).toBe('routine');
  expect((await routeForTurn(runtime().core, { models, classify: async () => undefined }, 'stock', context)).tier).toBe(
    'reasoning',
  );
  const route = await routeForTurn(
    runtime().core,
    { models, classify: async () => ({ choice: 'advanced', tokens: 1 }) },
    'stock',
    context,
  );
  expect(route.modelForAttempt(1)).toBe('large');
});

it('allows an explicit escalation policy while preserving explicit escalation and Jev confidence', async () => {
  const policy = {
    models,
    reasoningSignal: (question: string) => question.includes('comparer'),
    classify: async () => ({ choice: 'routine' as const, confidence: 1, tokens: 2 }),
  };
  expect((await routeForTurn(runtime().core, policy, 'comparer', context)).tier).toBe('reasoning');
  expect((await routeForTurn(runtime().core, policy, 'Compare', context)).tier).toBe('routine');
  expect((await routeForTurn(runtime().core, policy, 'Compare', { ...context, needsReasoning: true })).tier).toBe(
    'reasoning',
  );
  expect(
    (await routeForTurn(runtime().core, { ...policy, classify: async () => undefined }, 'Compare', context)).tier,
  ).toBe('reasoning');
  expect((await routeForTurn(runtime().core, { models }, 'Yield', context)).tier).toBe('routine');
});

it('keeps ineligible tiers out of retries', async () => {
  const route = await routeForTurn(runtime().core, { models, eligible: ['routine', 'advanced'] }, 'stock', context);
  expect([0, 1, 2].map(route.modelForAttempt)).toEqual(['small', 'large', 'large']);
});

it('does not coerce untrusted classifier scores to authorize the routine tier', async () => {
  async function classify() {
    return {
      choice: 'routine' as const,
      confidence: '1' as unknown as number,
      tokens: 1,
    };
  }
  expect((await routeForTurn(runtime().core, { models, classify }, 'stock', context)).tier).toBe('reasoning');
});

it('observes the floor separately from availability and freezes retry order', async () => {
  const observed: string[] = [];
  const eligible: ('reasoning' | 'advanced')[] = ['reasoning', 'advanced'];
  const route = await routeForTurn(
    runtime().core,
    { models, eligible, onRoute: (floor, tier) => observed.push(floor, tier) },
    'stock',
    context,
  );
  eligible.pop();
  expect(observed).toEqual(['routine', 'reasoning']);
  expect([0, 1, Number.MAX_SAFE_INTEGER].map(route.modelForAttempt)).toEqual(['medium', 'large', 'large']);
  await expect(
    routeForTurn(runtime().core, { models, eligible: ['routine'] }, 'stock', { ...context, needsReasoning: true }),
  ).rejects.toThrow('No eligible model');
});
