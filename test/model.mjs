import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

const images = [{ mediaType: 'image/png', data: Uint8Array.of(1, 2, 3) }];
const output = z.object({ total: z.int() });
let count = 0;
const rows = new Map();
const storage = {
  withLock: (_, work) => work(),
  load: id => rows.get(id),
  save: (id, body) => rows.set(id, body),
};
const model = {
  async doGenerate({ prompt, tools, responseFormat }) {
    count++;
    if (count === 1 || count === 5) {
      assert.ok(!JSON.stringify(prompt).includes('image/png'));
      assert.equal(responseFormat, undefined);
      return { content: [{ type: 'text', text: 'next' }] };
    }
    const attached = prompt.filter(m => m.role === 'user' && m.content.some(p => p.type === 'file'));
    assert.equal(attached.length, 1);
    assert.equal(attached[0].content[0].text, 'How much?');
    const file = attached[0].content[1];
    assert.deepEqual(file.data.data, Uint8Array.of(1, 2, 3));
    assert.equal(file.mediaType, 'image/png');
    file.data.data.fill(0);
    if (tools) assert.equal(responseFormat.schema.properties.total.type, 'integer');
    else assert.equal(responseFormat, undefined);
    const part =
      count === 2
        ? { type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }
        : { type: 'text', text: tools ? '{"total":20000,"extra":1}' : 'accept' };
    return { content: [part], usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } } };
  },
};
const thread = createAgent({ model, tools: { tables }, storage }).thread();
assert.equal((await thread.run('Hello')).text, 'next');
const answer = await thread.run('How much?', { images, output });
assert.deepEqual(answer.output, { total: 20000 });
assert.equal(answer.totalTokens, 9);
assert.deepEqual(calls, [4]);
assert.ok(!/extra|image\/png/.test(rows.get(thread.id)));
assert.equal((await thread.run('Next')).text, 'next');
for (const text of ['{"total":"1"}', 'bad', '']) {
  const agent = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text }] };
      },
    },
  });
  assert.equal((await agent.run('price', { output })).finishReason, 'error');
}
await assert.rejects(thread.run('image', { images: [{ mediaType: 'image/png', data: new Uint8Array(4194305) }] }));
assert.equal(count, 5);

await assert.rejects(thread.run('many', { images: Array(130000).fill(images[0]) }), /Invalid or oversized/);
