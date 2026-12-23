import { capture } from './turn.mjs';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';

export const cases = [
  { id: 'lookup', question: 'How many red bottles are in stock? Reply with the count only.' },
  {
    id: 'missing',
    question: 'How many bottles are in stock? If the color is missing, reply only "Which color?".',
    missing: true,
  },
];
cases.push({ ...cases[0], id: 'correction', wrong: true });

function fixture({ missing, wrong }) {
  let step = 0,
    reviews = 0;
  const verdict = () => (!reviews++ && (wrong || missing) ? 'arguments' : 'accept');
  return new MockLanguageModelV4({
    modelId: 'fixture',
    async doGenerate({ tools, prompt, responseFormat }) {
      let part;
      if (responseFormat?.type === 'json') {
        const keys = responseFormat.schema.properties;
        const answer = keys.difficulty
          ? { difficulty: { choice: 'routine', confidence: 1 }, read: { choice: 'stock', confidence: 1 } }
          : { review: verdict() };
        part = { type: 'text', text: JSON.stringify(answer) };
      } else if (!tools?.length) part = { type: 'text', text: verdict() };
      else if (step++ < (wrong ? 2 : 1)) {
        const sku = wrong && step === 1 ? 'blue' : 'red';
        part = {
          type: 'tool-call',
          toolCallId: String(step),
          toolName: 'stock',
          input: JSON.stringify({ sku }),
        };
      } else {
        const output = prompt.flatMap(m => (m.role === 'tool' ? m.content : [])).at(-1)?.output;
        part = { type: 'text', text: missing ? 'Which color?' : String(output?.value?.count) };
      }
      return {
        content: [part],
        usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
        warnings: [],
        finishReason: { unified: part.type === 'text' ? 'stop' : 'tool-calls' },
      };
    },
  });
}

export async function replay(task) {
  const reads = [];
  const stock = {
    description: 'Check stock of one bottle color. Never assume a color.',
    inputSchema: z.object({ sku: z.enum(['red', 'blue']) }),
    outputSchema: z.object({ count: z.int() }),
    execute({ sku }) {
      reads.push(sku);
      return { count: sku === 'red' ? 12 : 8 };
    },
  };
  const model = fixture(task);
  const { turn, logger: diagnostics } = capture();
  const result = await createAgent({ logger: diagnostics, model, tools: { stock: tool(stock) } }).run(task.question);
  const calls = model.doGenerateCalls.length;
  assert.equal(turn.totalTokens, calls * 7);
  return { answer: result.output?.trim(), reads, calls };
}
