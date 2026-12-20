import { openAiModels } from '../../../../examples/typescript/support/models.mjs';
import { createAgent } from '@agent-inside/core';
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { tool } from '@agent-inside/core';
import { workersWithJev } from '../../../../examples/typescript/support/workers.mjs';

for (const oversized of [false, true])
  test(
    oversized
      ? 'a screen never drafts from a partial page when validated evidence exceeds the limit'
      : 'a screen carries public turn data and instructions into the draft without a second inference',
    async () => {
      const prompts = [];
      let reads = 0;
      const model = workersWithJev(
        {
          async run(_, body) {
            prompts.push(JSON.stringify(body));
            if (body.questions) {
              const choice = choice => ({ type: 'choice', choice, confidence: 1 });
              const answers = body.questions.difficulty
                ? { difficulty: choice('routine'), read: choice('stock') }
                : { review: choice('accept') };
              return { result: { answers, usage: { input_tokens: 3, output_tokens: 1 } } };
            }
            const name = body.tools.some(tool => tool.name === 'stock') ? 'stock' : 'answer_question';
            return {
              status: 'completed',
              output: [
                {
                  type: 'function_call',
                  name,
                  arguments: JSON.stringify(name === 'stock' ? {} : { message: '1 carton' }),
                },
              ],
              usage: { total_tokens: 5 },
            };
          },
        },
        'offline',
        { models: openAiModels('') },
      );
      const stock = tool({
        kind: 'read',
        description: 'Check stock',
        paginate: true,
        outputSchema: z.object({ items: z.array(z.string()) }),
        execute() {
          reads++;
          return { items: Array(oversized ? 2000 : 1).fill('public-item'), secret: 'private-canary' };
        },
      });
      const agent = createAgent({ model, tools: { stock } });
      const response = await agent.run('Check stock', {
        limits: { maxToolOutputBytes: 128 },
        instructions: 'Preserve carton units',
        context: { secret: 'private-context' },
        ephemeral: { unit: 'carton-unit' },
      });
      assert.equal(reads, 1);
      assert.doesNotMatch(prompts.join(''), /private-canary|private-context/);
      if (oversized) {
        assert.equal(response.errorCode, 'exhausted');
        assert.doesNotMatch(response.text, /1 carton/);
        assert.doesNotMatch(prompts.join(''), /public-item/);
      } else {
        assert.equal(response.text, '1 carton');
        const drafts = prompts.filter(prompt => prompt.includes('public-item'));
        assert.ok(drafts.length >= 2);
        assert.ok(!drafts.some(prompt => prompt.includes('review')));
        for (const prompt of drafts) {
          assert.match(prompt, /Preserve carton units/);
          assert.match(prompt, /carton-unit/);
        }
      }
    },
  );
