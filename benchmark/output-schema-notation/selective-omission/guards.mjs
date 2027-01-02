import { registerHooks } from 'node:module';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { sdk } from '../size-fallback/trace.mjs';
registerHooks({
  load(url, ctx, next) {
    const r = next(url, ctx);
    if (url.endsWith('/size-fallback/guards.mjs')) r.source = String(r.source).replace("'ABC'", "'AD'");
    return r;
  },
});
await import('../size-fallback/guards.mjs');
for (const arm of 'AD') {
  const { Turn, tool, createAgent } = await sdk(arm);
  const cents = '{"description":"amount in cents","type":"number"}';
  for (const other of [
    cents,
    '{"type":"number","description":"amount in cents"}',
    cents.replace('cents', 'yen'),
    null,
  ]) {
    const t = new Turn();
    const step = x => JSON.parse(t.step(JSON.stringify(x)));
    step({ open: null, guidance: {}, maxSteps: 2 });
    step({ calls: [1, 2].map(id => ({ name: 'price', args: { id } })) });
    step({ result: 25, outputSchema: cents });
    const cmd = step({ result: 50, outputSchema: other });
    assert(cmd.answerOnly);
    assert.equal(!!cmd.hintedGenerate, other === cents);
    t.free();
  }
  for (const target of ['large', 'small']) {
    const outputs = [];
    const tools = Object.fromEntries(
      ['large', 'small', 'hidden'].map((name, i) => [
        name,
        tool({
          enabled: true,
          description: name,
          inputSchema: z.object({}),
          outputSchema: z.string().describe(name + 'marker' + 'x'.repeat(i ? 31000 : 35000)),
          execute: () => 'done',
        }),
      ]),
    );
    let hooks = 0;
    const agent = createAgent({
      tools,
      limits: { maxSteps: 1 },
      plugins: [
        {
          id: 'narrow',
          hooks: {
            beforeGenerate() {
              hooks++;
              return { activeTools: ['large', 'small'], context: 'fixed' };
            },
          },
        },
      ],
      model: {
        async doGenerate(o) {
          outputs.push(o);
          if (o.tools.length) {
            assert.deepEqual(
              o.tools.map(t => t.name),
              ['large', 'small'],
            );
            assert.equal(o.tools[0].description, 'large');
            assert.equal(o.tools[1].description.includes('smallmarker'), arm === 'D');
            return {
              content: [{ type: 'tool-call', toolName: target, toolCallId: 'r', input: '{}' }],
              finishReason: { unified: 'tool-calls' },
            };
          }
          assert.equal(JSON.stringify(o.prompt).includes(target + 'marker'), target === 'small' && arm === 'D');
          return { content: [{ type: 'text', text: 'ok' }], finishReason: { unified: 'stop' } };
        },
      },
    });
    await Promise.all([agent.run('check'), agent.run('check')]);
    assert.equal(outputs.length, 4);
    assert(hooks <= 4);
  }
}
