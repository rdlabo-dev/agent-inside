// Fixed reads. The actual SDK constructs the initial and final prompts.
// No network, registrations with side effects or changes to the provider.
import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import { indexTools } from '../../../../sdk/typescript/core/dist/catalog.js';
import { loadTurn } from '../../../../sdk/typescript/core/dist/turn.js';
import { finalNotes } from '../../field-hints.mjs';

function scalar(value) {
  return typeof value === 'string' ? z.string() : typeof value === 'number' ? z.number() : z.boolean();
}
export async function turn(t) {
  const observed = [];
  const tools = Object.fromEntries(
    Object.entries(t.tools).map(([name, def]) => {
      const schema = Object.fromEntries(Object.entries(def.rows[0].value).map(([k, v]) => [k, scalar(v)]));
      if (def.label) schema[def.field] = schema[def.field].describe(def.label);
      return [
        name,
        tool({
          description: def.description,
          inputSchema: z.strictObject({ id: z.string() }),
          outputSchema: z.strictObject(schema),
          execute({ id }) {
            observed.push([name, id]);
            return structuredClone(def.rows.find(r => r.id === id).value);
          },
        }),
      ];
    }),
  );
  const { catalog } = indexTools(tools);
  const plan = Object.entries(t.tools).flatMap(([name, def]) => def.rows.map(r => [name, r.id]));
  const visible = new Map();
  let initial, final;
  const model = {
    async doGenerate(request) {
      if (request.tools?.length) {
        assert(!initial);
        initial = request;
        for (const entry of request.tools) {
          const data = catalog.get(entry.name);
          if (!data?.read) continue;
          const output = data.outputSchema();
          const withSchema = loadTurn().describe(data.description, JSON.stringify(output));
          visible.set(entry.name, {
            description: entry.description,
            properties: entry.description === withSchema ? output.properties : undefined,
          });
        }
        const content = plan.map(([toolName, id], i) => ({
          type: 'tool-call',
          toolName,
          input: JSON.stringify({ id }),
          toolCallId: 'i' + i,
        }));
        return { content, finishReason: { unified: 'tool-calls' } };
      }
      assert(!final && initial);
      final = request;
      return { content: [{ type: 'text', text: 'ok' }], finishReason: { unified: 'stop' } };
    },
  };
  const agent = createAgent({ model, tools, ...(t.cap === 5 ? {} : { limits: { maxSteps: t.cap } }) });
  const result = await agent.run(t.q, { storage: memoryStorage() });
  assert.equal(result.output, 'ok');
  assert.deepEqual(observed, plan);
  assert.equal(observed.length, t.cap);
  assert.ok(final.prompt[0].content.includes('No more tools. Answer from verified evidence'));
  assert.deepEqual(finalNotes(initial, visible, false), {});
  const notes = finalNotes(final, visible, true);
  const names = [...new Set(observed.map(([k]) => k))].sort();
  const full = Object.fromEntries(names.map(n => [n, visible.get(n).description]));
  return { initial, final, observed, notes, full, visible };
}

export async function serialize(request, model) {
  let wire;
  const client = createOpenAI({
    apiKey: 'offline',
    baseURL: 'http://127.0.0.1:1/v1',
    async fetch(url, o) {
      assert.equal(String(url), 'http://127.0.0.1:1/v1/responses');
      wire = JSON.parse(o.body);
      return Response.json({
        id: 'resp_1',
        created_at: 0,
        object: 'response',
        status: 'completed',
        error: null,
        incomplete_details: null,
        model,
        output: [
          {
            type: 'message',
            id: 'm',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'ok', annotations: [] }],
            status: 'completed',
          },
        ],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      });
    },
  }).responses(model);
  await client.doGenerate({ ...request, providerOptions: { openai: { store: false, reasoningEffort: 'none' } } });
  assert(!wire.tools?.length);
  return wire;
}
