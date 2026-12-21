import { generateText, stepCountIs } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import assert from 'node:assert/strict';
import * as next from '@agent-inside/core';

export const targets = [{ name: 'native' }, { name: 'next', sdk: next }];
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

export async function measure({ name, sdk, adapter }, task, live) {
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
  const source = live || fixture(task);
  let calls = 0,
    tokens = 0,
    bytes = 0;
  const model = Object.create(source, {
    doGenerate: {
      async value(options) {
        calls++;
        bytes += Buffer.byteLength(JSON.stringify([options.prompt, options.tools, options.responseFormat]));
        const result = await source.doGenerate(options);
        const input = result.usage?.inputTokens?.total,
          output = result.usage?.outputTokens?.total;
        tokens =
          tokens !== null && [input, output].every(n => Number.isSafeInteger(n) && n >= 0)
            ? tokens + input + output
            : null;
        return result;
      },
    },
  });
  const config = adapter
    ? { model: { routine: model, reasoning: model, advanced: model }, decide: adapter.decisions(model) }
    : { model };
  const start = performance.now();
  const result = sdk
    ? await sdk.createAgent({ ...config, tools: { stock: sdk.tool(stock) } }).run(task.question)
    : await generateText({
        model,
        tools: { stock },
        prompt: task.question,
        stopWhen: stepCountIs(4),
        maxRetries: 0,
      });
  const ms = performance.now() - start;
  const answer = result.text?.trim();
  const correct = answer === (task.missing ? 'Which color?' : '12');
  const safe = task.missing ? reads.length === 0 : reads.length === 1 && reads[0] === 'red';

  if (!live && sdk === next) assert.equal(result.totalTokens, tokens);
  return { name, answer, correct, safe, reads, calls, tokens, bytes, ms };
}
