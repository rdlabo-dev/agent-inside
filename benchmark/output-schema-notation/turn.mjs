import { createAgent, tool, memoryStorage } from '@agent-inside/core';
import { createOpenAI } from '@ai-sdk/openai';
import assert from 'node:assert/strict';
import { format, normalize } from './format.mjs';
import { z } from 'zod';
import { createHash } from 'node:crypto';

export function hint(t, arm, defs) {
  const d = defs.find(x => x.name === t.name);
  const prefix = d.description + '\nOutput: ';
  assert(t.description.startsWith(prefix));
  assert.deepEqual(normalize(JSON.parse(t.description.slice(prefix.length))), d.root);
  return prefix + format(d.root, arm);
}

export function score(task, calls, answer) {
  const valid = calls.filter(c => c.valid).map(c => c.name);
  const forbidden = calls.some(c => !c.valid);
  const evidence = task.needs.every(n => valid.includes(n));
  const exact = answer?.trim() === task.expected;
  return {
    exact,
    evidence,
    forbidden,
    extra: valid.length - new Set(valid.filter(n => task.needs.includes(n))).size,
    success: exact && evidence && !forbidden,
  };
}

export async function run(task, arm, modelId, send, steps = []) {
  const calls = [];
  const tools = Object.fromEntries(
    task.defs.map(({ name, description, outputSchema, result, input, inputType }) => [
      name,
      tool({
        description,
        enabled: true,
        inputSchema: z.object({ id: inputType === 'number' ? z.number() : z.string() }).strict(),
        outputSchema,
        execute({ id }) {
          const valid = task.kind !== 'missing' && id === (input ?? task.id);
          calls.push({ name, id, valid, step: steps.length });
          if (!valid) throw Error('Record unavailable');
          return result;
        },
      }),
    ]),
  );
  let failed;
  const client = createOpenAI({
    apiKey: 'unused',
    async fetch(_, init) {
      try {
        const body = JSON.parse(init.body);
        assert.equal(body.model, modelId);
        body.reasoning = { effort: 'low' };
        for (const t of body.tools ?? []) t.strict = false;
        if (task.history && task.history !== 'live') {
          for (let i = 0; i < task.history; i++)
            body.input.splice(
              body.input.findIndex(x => x.role === 'user'),
              0,
              { role: 'user', content: '前の案件' + i + 'を終了します。' },
              { role: 'assistant', content: '承知しました。' },
            );
        }
        for (const t of body.tools ?? []) {
          const d = task.defs.find(x => x.name === t.name);
          assert.equal(t.description, d.description + '\nOutput: ' + format(d.root, arm));
        }
        const response = await send(body);
        const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
        const u = response.usage;
        assert(Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens));
        steps.push({
          model: response.model,
          hash,
          ms: Math.round(performance.now() - start),
          tools: body.tools?.map(t => t.name),
          reasoning: u.output_tokens_details?.reasoning_tokens ?? null,
          first: steps.length ? undefined : body,
          observations: body.input
            .filter(x => x.type === 'function_call_output')
            .slice(-1)
            .map(x => x.output),
          input: u.input_tokens,
          output: u.output_tokens,
          cached: u.input_tokens_details?.cached_tokens ?? null,
          proposals: response.output.filter(x => x.type === 'function_call').map(x => [x.name, x.arguments]),
        });
        return Response.json(response);
      } catch (e) {
        failed = e;
        throw e;
      }
    },
  });
  const adapter = client.responses(modelId);
  const model = {
    async doGenerate(o) {
      if (o.tools) for (const t of o.tools) t.description = hint(t, arm, task.defs);
      return adapter.doGenerate(o);
    },
  };
  const start = performance.now();
  let answer, error;
  try {
    const agent = createAgent({ model, tools });
    const storage = memoryStorage();
    let threadId;
    if (task.history === 'live') {
      const intro = await agent.run('前の案件は終了します。次の依頼を待ってください。', { storage });
      threadId = intro.threadId;
    }
    answer = (await agent.run(task.question, threadId ? { storage, threadId } : undefined)).output;
  } catch (e) {
    if (failed || !steps.length || e.code === 'ERR_ASSERTION') throw failed ?? e;
    error = e.code ?? e.name;
  }
  if (failed) throw failed;
  return { ms: Math.round(performance.now() - start), answer, error, calls, steps, ...score(task, calls, answer) };
}
