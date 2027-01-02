import { createAgent, tool } from '@agent-inside/core';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { render } from './design.mjs';
import { score } from '../turn.mjs';

export function apply(body, job, executed, first) {
  const { task, arm, timing, desc } = job;
  const form = (timing === 'P1' && !first) || (timing === 'P2' && !executed) ? 'None' : arm;
  function suffix(d) {
    const value = render(d, form, desc);
    return value ? '\nOutput: ' + value : '';
  }
  for (const t of body.tools ?? []) {
    const d = task.defs.find(x => x.name === t.name);
    assert.equal(t.description, d.description + '\nOutput: ' + render(d, 'F'));
    if (form !== 'Current') t.description = d.description + suffix(d);
  }
  for (const item of body.input) {
    if (!['developer', 'system'].includes(item.role)) continue;
    const marker = '\nRead result schemas:';
    if (!item.content.includes(marker)) continue;
    const [prefix, schemas] = item.content.split(marker);
    const lines = schemas
      .trim()
      .split('\n')
      .map(line => {
        const d = task.defs.find(x => line.startsWith(JSON.stringify(x.name) + ': '));
        assert.deepEqual(JSON.parse(line.slice(line.indexOf(': ') + 2)), JSON.parse(render(d, 'F')));
        return JSON.stringify(d.name) + ': ' + render(d, form, desc);
      });
    if (form !== 'Current') item.content = prefix + (form === 'None' ? '' : marker + '\n' + lines.join('\n'));
  }
  return form;
}
export async function run(job, send, steps = []) {
  const { task, model, fixed } = job;
  const calls = [];
  const tools = Object.fromEntries(
    task.defs.map(({ name, description, inputType, outputSchema, input, result }) => [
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
  const start = Date.now();
  let failure,
    injected = false;
  const client = createOpenAI({
    apiKey: 'unused',
    async fetch(_, init) {
      try {
        const body = JSON.parse(init.body);
        assert.equal(body.model, model);
        body.reasoning = { effort: 'low' };
        for (const t of body.tools ?? []) t.strict = false;
        if (fixed && !injected) {
          injected = true;
          return Response.json({
            id: 'resp_seed',
            created_at: 1,
            model,
            status: 'completed',
            usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
            output: [
              {
                id: 'fc_seed',
                call_id: 'call_seed',
                type: 'function_call',
                name: task.needs[0],
                arguments: JSON.stringify({ id: task.id }),
                status: 'completed',
              },
            ],
          });
        }
        const form = apply(body, job, calls.length > 0, steps.length === 0);
        if (fixed && !steps.length) assert(calls[0]?.valid);
        const response = await send(body);
        const u = response.usage;
        assert(Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens));
        steps.push({
          body,
          form,
          ms: Date.now() - start,
          model: response.model,
          input: u.input_tokens,
          output: u.output_tokens,
          cached: u.input_tokens_details?.cached_tokens ?? null,
          reasoning: u.output_tokens_details?.reasoning_tokens ?? null,
          proposals: response.output.filter(x => x.type === 'function_call').map(x => [x.name, x.arguments]),
        });
        return Response.json(response);
      } catch (e) {
        failure = e;
        throw e;
      }
    },
  });
  const agent = createAgent({ tools, model: client.responses(model) });
  let answer, error;
  try {
    answer = (await agent.run(task.question)).output;
  } catch (e) {
    if (failure || !steps.length) throw failure ?? e;
    error = e.code ?? e.name;
  }
  if (failure) throw failure;
  return {
    id: job.id,
    started: new Date(start),
    ms: Date.now() - start,
    calls,
    steps,
    answer,
    error,
    ...score(task, calls, answer),
  };
}
