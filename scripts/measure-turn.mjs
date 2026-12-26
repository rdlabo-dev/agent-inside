import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const start = performance.now();
const { createAgent, memoryStorage, tool } = await import('@agent-inside/core');
const imported = performance.now();
const agent = createAgent({
  model: {
    async doGenerate() {
      return { content: [{ type: 'text', text: 'OK' }] };
    },
  },
});
assert.equal((await agent.run('Question')).output, 'OK');
const first = performance.now();
for (let i = 0; i < 100; i++) await agent.run('Question');
const warmed = performance.now();
for (let i = 0; i < 500; i++) await agent.run('Question');
const metrics = { import: imported - start, first: first - imported, warm: (performance.now() - warmed) / 500 };

// Hold the output size constant and consume events after the result to exercise the backlog.
const { z } = await import('zod');
const read = tool({ description: 'Lookup', inputSchema: z.object({}), outputSchema: z.string(), execute: () => 'OK' });
for (const count of [0, 32]) {
  const tools = Object.fromEntries(Array.from({ length: count }, (_, i) => ['lookup' + i, read]));
  for (const parts of [16, 1024]) {
    const delta = 'x'.repeat(16384 / parts);
    const streaming = createAgent({
      tools,
      model: {
        async doGenerate() {
          throw new Error('Expected streaming');
        },
        async doStream() {
          let sent = 0;
          return {
            stream: new ReadableStream({
              pull(controller) {
                if (sent++ < parts) controller.enqueue({ type: 'text-delta', id: '1', delta });
                else {
                  controller.enqueue({ type: 'finish', finishReason: { unified: 'stop' } });
                  controller.close();
                }
              },
            }),
          };
        },
      },
    });
    await streaming.stream('Question', { storage: memoryStorage() }).result;
    const before = performance.now();
    const reply = streaming.stream('Question', { storage: memoryStorage() });
    const result = await reply.result;
    let text = '';
    for await (const event of reply.stream) if (event.type === 'text') text += event.text;
    metrics[`stream ${count} tools / ${parts} chunks`] = performance.now() - before;
    assert.equal(text, delta.repeat(parts));
    assert.equal(result.output, text);
  }
}
console.log(JSON.stringify(metrics));
