// Only the benchmark can import a separate build of main.
import { generateText, stepCountIs } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as next from '@agent-inside/core';

const [, , checkout, flag, provider] = process.argv;
if (process.argv.length > 3 && (process.argv.length !== 5 || flag !== '--live' || !provider))
  throw Error('Expected main checkout and --live ./model.mjs');
function load(path) {
  return import(pathToFileURL(resolve(path)));
}
const main = checkout && (await load(checkout + '/sdk/typescript/core/dist/index.js'));
const adapter = main && (await load(checkout + '/sdk/typescript/core/dist/ai-sdk.js'));
const live = provider && (await load(provider)).default;
if (flag) assert.equal(live?.specificationVersion, 'v4');
const targets = [['native', null], ...(main ? [['main', main]] : []), ['next', next]];
const cases = [
  { id: 'lookup', question: 'How many red bottles are in stock? Reply with the count only.' },
  {
    id: 'missing',
    question: 'How many bottles are in stock? If the color is missing, reply only "Which color?".',
    missing: true,
  },
];
if (!live) cases.push({ ...cases[0], id: 'correction', wrong: true });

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

async function measure([name, sdk], task) {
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
  const config =
    sdk && sdk === main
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
  if (!live) {
    if (sdk !== main) assert.equal(correct, true, JSON.stringify({ name, task, answer, reads, calls }));
    assert.deepEqual(reads, !sdk && task.wrong ? ['blue', 'red'] : task.missing ? (sdk ? [] : ['red']) : ['red']);
    if (sdk === next) assert.equal(result.totalTokens, tokens);
  }
  return { name, correct, safe, reads, calls, tokens, bytes, ms };
}

console.log(live ? 'Live ' + live.modelId : 'Scripted • synthetic tokens • local latency');
for (const task of cases) {
  const rows = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < targets.length; j++) rows.push(await measure(targets[(i + j) % targets.length], task));
  }
  for (const [name] of targets) {
    const runs = rows.filter(r => r.name === name);
    const passed = runs.filter(r => r.safe && r.correct).length;
    const median = key => runs.map(r => r[key]).sort((a, b) => a - b)[1];
    console.log(
      JSON.stringify({
        task: task.id,
        name,
        passed,
        correct: runs.filter(r => r.correct).length,
        safe: runs.filter(r => r.safe).length,
        runs: runs.length,
        reads: runs.map(r => r.reads),
        medianCalls: median('calls'),
        medianTokens: runs.some(r => r.tokens === null) ? null : median('tokens'),
        medianBytes: median('bytes'),
        medianMs: +median('ms').toFixed(2),
      }),
    );
    if (live && passed !== runs.length) process.exitCode = 1;
  }
}
