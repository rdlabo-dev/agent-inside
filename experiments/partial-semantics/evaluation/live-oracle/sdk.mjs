// Study-only adapter. Each job has a new SDK thread and a synthetic read-only service.
import { strict as assert } from 'node:assert';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';

const { createAgent, memoryStorage, tool } = await import(
  process.env.ORACLE_SDK
    ? pathToFileURL(process.env.ORACLE_SDK)
    : new URL('../../../../sdk/typescript/core/dist/index.js', import.meta.url)
);

function localReply(model, text) {
  assert.equal(typeof text, 'string');
  return {
    id: 'resp_local',
    created_at: 0,
    object: 'response',
    status: 'completed',
    model,
    error: null,
    incomplete_details: null,
    output: [
      {
        type: 'message',
        id: 'item0',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  };
}

function counts() {
  return { inputTokens: 0, outputTokens: 0, cached: 0, reasoning: 0, llmCalls: 0, toolCalls: 0, directCalls: 0 };
}

export async function execute({ model, arm, case: fixture, adapter }, send) {
  const started = performance.now();
  assert.equal(typeof fixture.question, 'string');
  const study = adapter(fixture, arm);
  const reads = [];
  const answers = [];
  const byTurn = [];
  let status,
    failure,
    interruption,
    turn = 0;
  let modelMs = 0,
    toolMs = 0,
    waiting = 0,
    firstRead,
    transformMs = 0,
    simulationMs = 0;
  function totals() {
    const total = counts();
    for (const row of byTurn) for (const k of Object.keys(total)) total[k] += row[k];
    const localMs = performance.now() - started - modelMs - toolMs - simulationMs;
    return { ...total, turns: turn, localMs, modelMs, toolMs, transformMs, simulationMs };
  }
  const tools = Object.fromEntries(
    Object.entries(study.tools).map(([name, def]) => {
      const { description, inputSchema = z.strictObject({}), outputSchema } = def;
      return [
        name,
        tool({
          description,
          inputSchema,
          outputSchema,
          async execute(args) {
            if (waiting++ === 0) firstRead = performance.now();
            byTurn.at(-1).toolCalls++;
            try {
              const value = await def.execute(args);
              // A fixture must not expose a pre-validation value that the SDK would strip.
              assert.deepEqual(outputSchema.parse(value), value);
              await wait(30);
              reads.push({ name, args: structuredClone(args), value: structuredClone(value), turn });
              return value;
            } catch (error) {
              failure = error;
              throw error;
            } finally {
              if (!--waiting) toolMs += performance.now() - firstRead;
            }
          },
        }),
      ];
    }),
  );
  const provider = createOpenAI({
    apiKey: 'local',
    baseURL: 'http://127.0.0.1:1/v1',
    async fetch(url, options) {
      try {
        if (failure) throw failure;
        assert.equal(String(url), 'http://127.0.0.1:1/v1/responses');
        const raw = JSON.parse(options.body);
        assert(raw.model === model && !raw.store && raw.reasoning.effort === 'none');
        const start = performance.now();
        const { body, direct } = (await study.transform?.({ body: raw, reads, turn })) ?? { body: raw };
        transformMs += performance.now() - start;
        const row = byTurn.at(-1);
        if (direct !== undefined) {
          row.directCalls++;
          return Response.json(localReply(model, direct));
        }
        assert(body?.input && body.model === model);
        row.llmCalls++;
        const at = performance.now();
        let result;
        try {
          result = await send(body);
        } finally {
          modelMs += performance.now() - at;
        }
        const u = result.usage;
        assert(Number.isFinite(u.input_tokens) && Number.isFinite(u.output_tokens));
        row.inputTokens += u.input_tokens;
        row.outputTokens += u.output_tokens;
        row.cached += u.input_tokens_details?.cached_tokens ?? 0;
        row.reasoning += u.output_tokens_details?.reasoning_tokens ?? 0;
        return Response.json(result);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  }).responses(model);
  const agent = createAgent({
    tools,
    model: {
      doGenerate(options) {
        return provider.doGenerate({
          ...options,
          providerOptions: { openai: { store: false, reasoningEffort: 'none' } },
        });
      },
    },
  });
  const storage = memoryStorage();
  try {
    let threadId;
    let user = fixture.question;
    while (user !== undefined && turn < 5) {
      assert.equal(typeof user, 'string');
      turn++;
      byTurn.push(counts());
      let result;
      try {
        result = await agent.run(user, { storage, threadId });
      } catch (error) {
        if (failure) throw failure;
        status = 'error';
        interruption = { name: error.name, reason: error.reason, limitReason: error.limitReason };
        answers.push('');
        break;
      }
      if (failure) throw failure;
      const usage = byTurn.at(-1);
      assert.equal(result.usage.totalTokens, usage.inputTokens + usage.outputTokens);
      threadId = result.threadId;
      status = result.status;
      const answer = result.output ?? '';
      answers.push(answer);
      if (status !== 'completed') break;
      const at = performance.now();
      user = await study.reply?.({ answer, reads, turn });
      simulationMs += performance.now() - at;
      if (user !== undefined) {
        assert(threadId);
        if (turn === 5) status = 'turn_limit';
      }
    }
    const metrics = totals();
    const answer = answers.at(-1);
    const grade = study.grade({ answer, answers, reads, status, gold: fixture.gold });
    return {
      ...grade,
      success: status === 'completed' && grade.success,
      status,
      interruption,
      ...metrics,
      answer,
      ...(turn > 1 ? { answers, byTurn } : {}),
      reads: reads.map(({ name, args, turn }) => ({ name, args, turn })),
    };
  } catch (error) {
    throw Object.assign(error, { partial: totals() });
  }
}
