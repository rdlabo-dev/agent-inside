import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import cases from './plugin-controls.json' with { type: 'json' };

for (const row of cases) {
  const executed = [],
    prompts = [],
    reviewed = [],
    access = [];
  const stock = tool({
    description: 'Count stock',
    inputSchema: z.object({ quantity: z.int(), label: z.string().optional() }),
    outputSchema: z.int(),
    ...(row.action && {
      id: 'stock.adjust',
      preview() {
        executed.push('preview');
        return { summary: 'Adjust?', revision: '1', changes: {} };
      },
    }),
    execute({ quantity }) {
      executed.push(quantity);
      return quantity;
    },
  });
  const model = {
    async doGenerate({ prompt }) {
      prompts.push(JSON.stringify(prompt));
      return {
        content:
          prompts.length === 1
            ? (row.batch ?? [row.quantity]).map((quantity, i) => ({
                type: 'tool-call',
                toolName: 'stock',
                toolCallId: String(i),
                input: JSON.stringify({ quantity, ...(row.padding && { label: 'x'.repeat(row.padding) }) }),
              }))
            : [{ type: 'text', text: 'done' }],
      };
    },
  };
  const plugins = [
    {
      id: 'review',
      hooks: {
        afterGenerate({ calls }) {
          if (row.reject && calls.length) reviewed.push(calls[0].args.quantity);
          if (row.alwaysReject || (row.reject && calls.length)) return { retry: { feedback: 'Review quantity' } };
        },
        onValidationError() {
          if (row.feedback) return { feedback: 'REPAIR' + 'x'.repeat(row.feedback) };
        },
      },
    },
  ];
  for (const quantity of row.fixes ?? [])
    plugins.push({ id: 'fix-' + quantity, hooks: { onValidationError: () => ({ args: { quantity } }) } });
  for (const answer of row.answers ?? [])
    plugins.push({ id: answer, hooks: { beforeGenerate: ({ step }) => (step ? { answer } : undefined) } });
  if (row.timeout)
    plugins.push({
      id: 'expired',
      timeoutMs: row.timeout,
      hooks: {
        async beforeGenerate({ step, getReads }) {
          if (!step) return;
          await Promise.resolve();
          access.push(getReads().length);
          // Block timers so the accessor itself has to enforce the deadline.
          const end = performance.now() + row.timeout * 2;
          while (performance.now() < end) {
            /* intentionally busy */
          }
          try {
            access.push(getReads().length);
          } catch {
            access.push('expired');
          }
          return { answer: 'late' };
        },
      },
    });
  if (row.projection)
    plugins.push({
      id: 'view',
      hooks: {
        beforeGenerate: ({ step }) =>
          step
            ? {
                replacements: [{ readIndex: 0, result: 'VIEW' + 'x'.repeat(row.projection) }],
                context: 'HINT' + 'y'.repeat(row.hint),
              }
            : undefined,
      },
    });
  const agent = createAgent({ model, version: '1', tools: { stock }, plugins, limits: { maxSteps: 2 } });
  const run = agent.run('Check stock', { storage: memoryStorage() });
  if (row.batch) {
    await assert.rejects(run, e => e.limitReason === 'request_size');
    assert.deepEqual(executed, []);
    assert.equal(prompts.length, 1);
    continue;
  }
  if (row.alwaysReject) await assert.rejects(run, e => e.reason === 'max_steps');
  else assert.equal((await run).output, 'done', row.case);
  assert.deepEqual(executed, row.executed, row.case);
  assert.equal(prompts.length, 2, row.case);
  if (row.feedback) assert.equal(prompts[1].includes('REPAIR'), row.included, row.case);
  if (row.reject) assert.deepEqual(reviewed, [row.reject]);
  if (row.timeout) assert.deepEqual(access, [1, 'expired']);
  if (row.projection) {
    assert.ok(prompts[1].includes('VIEW'));
    assert.ok(!prompts[1].includes('HINT'));
  }
}
