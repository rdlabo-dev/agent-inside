import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { createAgent, tool } from '@agent-inside/core';
import { tables, booking, calls } from './tools.ts';
import cases from './cases.json' with { type: 'json' };

for (const { question, steps, text, stop, allowed = true, calls: expected } of cases) {
  calls.length = 0;
  const context = { allowed };
  const model = new MockLanguageModelV4({
    modelId: 'offline',
    async doGenerate({ prompt, tools }) {
      let step = steps.shift();
      assert.ok(step);
      assert.equal(prompt[1].content[0].text, question);
      assert.ok(!JSON.stringify(prompt).includes('privateNote'));
      if (tools) {
        assert.equal(
          tools.some(t => t.name === 'booking'),
          context.allowed,
        );
        const def = tools.find(t => t.name === 'tables');
        assert.ok(def.description.includes('totalJPY'));
        assert.ok(def.inputSchema.properties.guests);
      } else {
        assert.ok(JSON.parse(prompt.at(-1).content[0].text).proposal.name);
        if (step === 'revoke') {
          context.allowed = false;
          step = 'accept';
        }
      }
      if (step === '$result') {
        const result = prompt.at(-1).content[0].output.value;
        step = String(result.totalJPY ?? result[0]);
      }
      const truncated = step === '$truncatedAccept';
      const malformed = step === '$invalidJson';
      if (truncated) step = 'accept';
      if (malformed) step = ['tables'];
      const part = Array.isArray(step)
        ? {
            type: 'tool-call',
            toolCallId: 't',
            toolName: step[0],
            input: malformed ? '{' : JSON.stringify(step[1]),
          }
        : { type: 'text', text: step };
      return {
        content: tools ? [part] : [{ type: 'reasoning', text: 'private' }, part],
        finishReason: { unified: truncated ? 'length' : Array.isArray(step) ? 'tool-calls' : 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
  const run = createAgent({ model, tools: { tables, booking } }).run(question, { context });
  if (stop === 'denied') await assert.rejects(run, /Access denied/);
  else {
    const result = await run;
    assert.equal(result.finishReason, stop ?? 'completed');
    assert.equal(result.text, text ?? null);
    assert.ok(result.totalTokens > 0);
  }
  assert.deepEqual(calls, expected);
  assert.equal(steps.length, 0);
}
console.log('TypeScript', cases.length, 'shared cases passed');

let generations = 0;
const large = createAgent({
  model: {
    async doGenerate({ tools }) {
      if (!tools) return { content: [{ type: 'text', text: 'accept' }] };
      generations++;
      return { content: [{ type: 'tool-call', toolName: 'large', input: '{}' }] };
    },
  },
  tools: {
    large: tool({
      description: 'large',
      inputSchema: z.object({}),
      outputSchema: z.string(),
      execute: () => 'x'.repeat(20000),
    }),
  },
});
assert.equal((await large.run('list')).finishReason, 'limit');
assert.equal(generations, 1);

// A malformed review charge must not buy another model request.
{
  let requests = 0;
  const agent = createAgent({
    tools: { tables },
    model: {
      async doGenerate() {
        requests++;
        return {
          content:
            requests === 1
              ? [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }]
              : [{ type: 'text', text: 'intent' }],
          usage: { inputTokens: { total: requests === 1 ? 5 : -4 }, outputTokens: { total: 0 } },
        };
      },
    },
  });
  const result = await agent.run('Table for four?', { tokenBudget: 6 });
  assert.equal(requests, 2);
  assert.equal(result.finishReason, 'limit');
  assert.equal(result.totalTokens, undefined);
}
