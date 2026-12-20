// Run in isolation with the optional vendor SDKs. See docs/typescript/providers/README.md.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAI } from 'agents/models/ai-sdk';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { tool, ToolKind } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { z } from 'zod';

const endpoint = { baseURL: 'https://mock.invalid/v1', apiKey: 'mock' };
const gateway = { id: 'inventory', skipCache: true, collectLog: false, requestTimeoutMs: 4000 };

for (const route of ['compatible', 'binding']) {
  test(route + ' reads the same stock with a separate reviewer', async t => {
    const requests = [];
    let reads = 0;
    function respond(model, body, options) {
      requests.push({ model, body, options });
      const names = body.tools?.map(tool => tool.function.name) ?? [];
      const review = model.endsWith('judge');
      const toolName = reads ? 'answer_question' : 'stock';
      const questions = review ? JSON.parse(body.messages.at(-1).content).questions : {};
      const answers = {};
      for (const name of Object.keys(questions)) {
        const choice = { read: 'stock', difficulty: 'routine', review: 'accept' }[name];
        answers[name] = name === 'review' ? choice : { choice, confidence: 1 };
      }
      const args = reads ? { message: '12 bottles' } : {};
      const message = body.response_format
        ? { content: JSON.stringify(answers) }
        : names.includes(toolName)
          ? {
              content: null,
              tool_calls: [
                {
                  type: 'function',
                  id: 'call' + requests.length,
                  function: { name: toolName, arguments: JSON.stringify(args) },
                },
              ],
            }
          : { content: '12 bottles' };
      return Response.json({
        id: 'mock',
        model,
        created: 1,
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', ...message },
            finish_reason: message.tool_calls ? 'tool_calls' : 'stop',
          },
        ],
        usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10, cost: 0.01 },
      });
    }
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      assert.equal(String(url), endpoint.baseURL + '/chat/completions');
      const body = JSON.parse(init.body);
      return respond(body.model, body);
    });
    const binding = { run: async (id, body, options) => respond(id, body, options) };
    const sdk =
      route === 'binding'
        ? createAI({ binding, ...gateway })
        : createOpenAICompatible({
            ...endpoint,
            name: 'mock',
            supportsStructuredOutputs: true,
            fetch: globalThis.fetch,
          });
    const prefix = route === 'binding' ? 'openai/' : '';
    const stock = tool({
      kind: ToolKind.Read,
      description: 'Read inventory',
      inputSchema: z.object({}),
      execute() {
        reads++;
        return { count: 12 };
      },
    });
    const tools = { stock };
    const agent = createAgent({ model: sdk(prefix + 'gen'), decide: sdk(prefix + 'judge'), tools });
    const turn = await agent.run('Stock?', {
      limits: { maxOutputTokens: 100, maxParallelReads: 1 },
    });
    assert.equal(turn.text, '12 bottles');
    assert.equal(reads, 1);
    assert.equal(turn.usage.totalTokens, 40);
    assert.deepEqual(
      requests.map(r => r.model),
      ['judge', 'gen', 'judge', 'gen'].map(id => prefix + id),
    );
    const [judge, gen] = requests;
    assert.equal(judge.body.response_format.type, 'json_schema');
    assert.equal(gen.body.max_tokens, route === 'compatible' ? 100 : undefined);
    assert.equal(gen.body.max_completion_tokens, route === 'binding' ? 100 : undefined);
    assert.equal(gen.body.parallel_tool_calls, undefined);
    if (route === 'binding') {
      assert.equal(gen.options.openaiEndpoint, '/v1/chat/completions');
      assert.deepEqual(gen.options.gateway, gateway);
      assert.equal(globalThis.fetch.mock.callCount(), 0);
    }
    assert.equal(turn.usage.cost, 0.04);
  });
}

for (const usage of [{ prompt_tokens: 7 }, {}]) {
  test('compatible stops a budgeted run on incomplete usage ' + JSON.stringify(usage), async t => {
    const send = t.mock.fn(async () =>
      Response.json({
        choices: [{ index: 0, message: { role: 'assistant', content: 'draft' }, finish_reason: 'stop' }],
        usage,
      }),
    );
    const chat = createOpenAICompatible({ ...endpoint, name: 'mock', fetch: send, supportsStructuredOutputs: true });
    const turn = await createAgent({ model: chat('gen') }).run('Stock?', { limits: { tokenBudget: 100 } });
    assert.equal(send.mock.callCount(), 1);
    assert.equal(turn.finishReason, 'budget_exceeded');
    assert.equal(turn.usage.totalTokens, null);
    assert.equal(turn.usage.inputTokens, usage.prompt_tokens ?? null);
    assert.equal(turn.usage.outputTokens, null);
  });
}
