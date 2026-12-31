// Run both guide snippets together, using only what the app installed.
import assert from 'node:assert/strict';
import { createAgent, memoryStorage } from '@agent-inside/core';
import { context, getBooking, guestPairs, reading } from '../plugin.mts';

for (const question of [reading.question, 'What is the total for booking B42?']) {
  const prompts = [];
  const model = {
    async doGenerate({ prompt }) {
      prompts.push(prompt);
      if (prompts.length > 1) return { content: [{ type: 'text', text: 'done' }] };
      const call = { type: 'tool-call', toolName: 'getBooking', toolCallId: 'booking', input: '{"bookingId":"B42"}' };
      return { content: [call] };
    },
  };
  const storage = memoryStorage();
  const agent = createAgent({ model, tools: { getBooking }, plugins: [guestPairs] });
  const result = await agent.run(question, { context, storage });
  assert.equal(result.usage.requests, 2);
  const record = (await storage.load(result.threadId)).messages.at(-1).tools[0].output;
  assert.deepEqual(record, { guests: 2, total: 100 });
  const output = prompts[1].find(m => m.role === 'tool').content[0].output;
  if (question === reading.question) {
    const [row, note] = output.value.split('\n');
    assert.deepEqual(JSON.parse(row), record);
    assert.equal(JSON.parse(note).calculation.fact, 'all paired');
  } else assert.deepEqual(output, { type: 'json', value: record });
}
