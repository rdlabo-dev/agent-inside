// Check real provider serialization with a local HTTP substitute, never credentials.
import assert from 'node:assert/strict';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAgent } from '@agent-inside/core';
import { z } from 'zod';

const text = '{"count":4}';
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const images = [{ data: Buffer.from(image, 'base64'), mediaType: 'image/png' }];
const output = z.strictObject({ count: z.int() });
const responses = [
  [
    opts => createOpenAI(opts).chat('gpt-4.1'),
    {
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 2 },
    },
  ],
  [
    opts => createAnthropic(opts)('claude-sonnet-4-6'),
    {
      type: 'message',
      id: 'test',
      role: 'assistant',
      model: 'claude-sonnet-4-6',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 2 },
    },
  ],
  [
    opts => createGoogleGenerativeAI(opts)('gemini-2.5-flash'),
    {
      candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
    },
  ],
];
for (const [connect, response] of responses) {
  let calls = 0;
  const model = connect({
    apiKey: 'local',
    async fetch(_, init) {
      calls++;
      const body = String(init.body);
      assert.ok(body.includes(image));
      assert.ok(body.includes('"count"'));
      return Response.json(response);
    },
  });
  const result = await createAgent({ model }).run('Number of seats?', { images, output });
  assert.deepEqual(result.output, { count: 4 }, model.provider);
  assert.equal(calls, 1);
  assert.equal(result.totalTokens, 7);
}
