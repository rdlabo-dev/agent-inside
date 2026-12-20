import assert from 'node:assert/strict';
import test from 'node:test';
import { answerStock } from '../../../../examples/typescript/worker.mjs';

test('direct Worker example accepts omitted IDs but never executes calls with invalid IDs', async () => {
  for (const call_id of [undefined, 'c1', '', '  ']) {
    const reads = [];
    const calls = [];
    const AI = {
      async run(model, input, options) {
        calls.push([model, options.gateway.id]);
        if (input.tool_choice?.name === 'decide') {
          const { questions } = JSON.parse(input.input.at(-1).content);
          const answers = Object.fromEntries(
            Object.keys(questions).map(key => [
              key,
              {
                choice: key === 'difficulty' ? 'routine' : key === 'read' ? 'other' : 'accept',
                confidence: 1,
              },
            ]),
          );
          return {
            status: 'completed',
            usage: { total_tokens: 2 },
            output: [{ type: 'function_call', name: 'decide', arguments: JSON.stringify(answers) }],
          };
        }
        return {
          status: 'completed',
          output: [
            input.input.at(-1).content.includes('"count":12')
              ? {
                  type: 'function_call',
                  name: 'answer_question',
                  arguments: JSON.stringify({ message: 'red: 12' }),
                }
              : { type: 'function_call', call_id, name: 'stock', arguments: JSON.stringify({ sku: 'red' }) },
          ],
          usage: { total_tokens: 7 },
        };
      },
    };
    const env = { AI, GATEWAY_ID: 'stock' };
    const response = await answerStock(
      env,
      new Request('https://example.test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'stock?' }),
      }),
      async sku => {
        reads.push(sku);
        return 12;
      },
    );
    assert.deepEqual(calls[1], ['openai/gpt-6-luna', 'stock']);
    if (call_id === undefined || call_id.trim()) {
      assert.deepEqual((await response.json()).data, { text: 'red: 12', finishReason: 'completed' });
      assert.deepEqual(reads, ['red']);
    } else {
      assert.equal(response.status, 422);
      assert.deepEqual(reads, []);
    }
  }
});
