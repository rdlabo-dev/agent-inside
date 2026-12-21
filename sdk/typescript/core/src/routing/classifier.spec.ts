import { expect, it, vi } from 'vitest';
import { createClassifier } from './classifier.js';
import { openRouterJev } from '../providers/openrouter/decisions.js';
import { runtime } from '../wasm.js';
import { routeForTurn } from './route-model.js';

const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };
const question = {
  type: 'choice',
  instructions: 'Which task?',
  criteria: { stock: 'inventory', other: 'other' },
} as const;
const read = { question, none: 'other' };

it('sends one OpenRouter Decisions request for difficulty and the read', async () => {
  const create = vi.fn(async () => ({
    answers: {
      difficulty: { type: 'choice', choice: 'routine', confidence: 0.9 },
      read: { type: 'choice', choice: 'stock', confidence: 1 },
    },
    usage: { inputTokens: 6, outputTokens: 3 },
  }));
  const classify = createClassifier(openRouterJev({ create }), {
    context: { sku: 'red' },
    read,
  });
  expect(await classify('stock?', true)).toMatchObject({ choice: 'routine', read: 'stock' });
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    decisionsRequest: {
      model: 'typesafe/jev-1.14',
      state: { question: 'stock?', hasPriorContext: true, sku: 'red' },
      questions: {
        read: question,
        difficulty: expect.objectContaining({
          criteria: expect.objectContaining({ routine: expect.any(String), advanced: expect.any(String) }),
        }),
      },
    },
  });
});

it('keeps valid choices when another answer is malformed', async () => {
  const answers = {
    difficulty: { type: 'choice', choice: 'routine', confidence: 2 },
    read: { type: 'choice', choice: 'stock', confidence: 1 },
  };
  const classify = createClassifier(async () => ({ answers, tokens: 17 }), { read });
  expect(await classify('read', false)).toMatchObject({ read: 'stock' });
  expect((await routeForTurn(runtime().core, { models, classify }, 'read', false)).modelForAttempt(0)).toBe('medium');
  answers.difficulty.confidence = 1;
  answers.read.choice = 'constructor';
  const next = await classify('read', false);
  expect(next?.read).toBeUndefined();
  expect(next?.choice).toBe('routine');
});

it('distinguishes skipped and unavailable classifications', async () => {
  const decide = vi.fn(async () => undefined);
  const classify = createClassifier(decide);
  expect((await routeForTurn(runtime().core, { models, classify }, '', false)).modelForAttempt(0)).toBe('small');
  expect(decide).not.toHaveBeenCalled();
  expect((await routeForTurn(runtime().core, { models, classify }, 'read', false)).modelForAttempt(0)).toBe('medium');
});

it('does not force a tool on an uncertain decision or change the chosen model', async () => {
  for (const confidence of [undefined, 0.79, 0.8]) {
    const classify = createClassifier(
      async () => ({
        tokens: 4,
        answers: {
          difficulty: { type: 'choice', choice: 'routine', confidence: 1 },
          read: { type: 'choice', choice: 'stock', confidence },
        },
      }),
      { read },
    );
    const result = await classify('Which one?', true);
    expect(result?.choice).toBe('routine');
    expect(result?.read).toBe(confidence === 0.8 ? 'stock' : undefined);
  }
});
