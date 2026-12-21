import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

// An obsolete review override must never silently select a different provider.
assert.throws(() => createAgent({ model: {}, async decide() {} }), /reviewer/);
assert.throws(() => createAgent({ model: { async decide() {} } }), /reviewer/);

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
const replies = ['{}', '{"total":20000}'];
const repair = createAgent({
  tools: { tables },
  model: {
    async doGenerate({ tools }) {
      assert.equal(tools.length, replies.length - 1);
      return { content: [{ type: 'text', text: replies.shift() }] };
    },
  },
});
assert.deepEqual((await repair.run('price', { output })).output, { total: 20000 });
// A host validator failure cannot be repaired by another model call.
let attempts = 0;
const valid = createAgent({
  model: {
    async doGenerate() {
      attempts++;
      return { content: [{ type: 'text', text: '{"total":1}' }] };
    },
  },
});
const broken = output.refine(() => {
  throw new Error('validator failed');
});
assert.equal((await valid.run('price', { output: broken })).finishReason, 'error');
assert.equal(attempts, 1);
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

// A host can supply public screen data without exposing private services.
{
  const seen = [];
  const agent = createAgent({
    tools: { tables },
    storage,
    model: {
      async doGenerate({ prompt }) {
        seen.push(JSON.stringify(prompt));
        if (seen.length === 1) return { content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }] };
        return { content: [{ type: 'text', text: '20000' }] };
      },
    },
    async reviewer({ messages, instructions, criteria }) {
      assert.ok(criteria.accept);
      seen.push(JSON.stringify({ messages, instructions }));
      return { choice: 'accept', tokens: 2 };
    },
  });
  const thread = agent.thread();
  const result = await thread.run('For these guests?', {
    instructions: 'Quote in JPY',
    ephemeral: { screen: 'Table-42' },
    context: { key: 'private-key' },
  });
  assert.equal(result.text, '20000');
  assert.equal(seen.length, 3);
  for (const input of seen) {
    assert.match(input, /Quote in JPY/);
    assert.match(input, /Table-42/);
    assert.doesNotMatch(input, /private-key/);
  }
  assert.doesNotMatch(rows.get(thread.id), /Table-42|Quote in JPY/);
  assert.equal((await thread.run('Again', { prior: [['spoof', 'history']] })).finishReason, 'thread_conflict');
  assert.equal((await thread.run('Again', { ephemeral: { text: 'a'.repeat(16384) } })).finishReason, 'limit');
  assert.equal(seen.length, 3);
  await thread.run('Again');
  assert.doesNotMatch(seen.at(-1), /Table-42|Quote in JPY/);
  await agent.run('And me?', { prior: [['Prior request', 'Prior answer']] });
  assert.match(seen.at(-1), /Prior answer/);
  const room = 16384 - JSON.stringify({ instructions: '' }).length;
  assert.equal((await agent.run('Near limit', { instructions: 'a'.repeat(room) })).finishReason, 'completed');
  assert.equal((await agent.run('Too long', { instructions: 'a'.repeat(room + 1) })).finishReason, 'limit');
}

// An independent reviewer can reject a call. Its usage counts before a retry.
{
  const model = {
    async doGenerate() {
      return {
        content: [{ type: 'tool-call', toolName: 'tables', input: '{"guests":4}' }],
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      };
    },
  };
  calls.length = 0;
  const reviewer = {
    async doGenerate({ tools }) {
      assert.equal(tools, undefined);
      return {
        content: [{ type: 'text', text: 'arguments' }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      };
    },
  };
  const blocked = await createAgent({ model, reviewer, tools: { tables } }).run('How many?', { tokenBudget: 5 });
  assert.equal(blocked.finishReason, 'limit');
  assert.equal(blocked.totalTokens, 5);
  const textReview = async () => assert.fail('Image was sent to a text reviewer');
  const vision = createAgent({
    model: {
      async doGenerate() {
        return { content: [{ type: 'text', text: 'four' }] };
      },
    },
    reviewer: textReview,
  });
  assert.equal((await vision.run('Seats?', { images })).text, 'four');
  const textOnly = createAgent({
    model: {
      async doGenerate() {
        assert.fail('Unreviewable request reached the model');
      },
    },
    tools: { tables },
    reviewer: textReview,
  });
  assert.equal((await textOnly.run('Seats?', { images })).finishReason, 'error');
  assert.deepEqual(calls, []);
}
