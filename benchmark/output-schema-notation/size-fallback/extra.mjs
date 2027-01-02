import { sdk, trace, size } from './trace.mjs';
import { run } from './offline.mjs';
import { z } from 'zod';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const results = [];
for (const arm of 'ABC') {
  const m = await sdk(arm);
  const { tool, createAgent } = m;
  for (const [n, prior, over] of [
    [16, false, 2250],
    [2, true, 245],
    [16, true, 1800],
    [16, true, 2200],
    [16, true, 3000],
    [16, false, 1],
  ]) {
    const base = await run(m, { n, prior });
    const r = await run(m, { n, prior, pad: 65536 + over - base.log[0].bytes });
    results.push({ arm, n, prior, over, checks: r.log.map(t => [t.kind, t.bytes, t.reads]), sent: r.sends });
    if (n === 2) assert.equal(r.log.at(-1).kind, 'full');
    if (over === 2250) assert.equal(r.log.at(-1).kind, 'none');
    if (over === 3000) assert.equal(r.error, 'request_size');
  }
  const invalid = tool({
    enabled: true,
    description: 'Look up',
    inputSchema: z.object({}),
    outputSchema: z.object({ amount: z.number() }),
    execute: () => ({ amount: 'invalid' }),
  });
  await assert.rejects(async () => invalid({}));
  const stock = tool({
    enabled: true,
    description: 'Look up stock by SKU',
    inputSchema: z.strictObject({ sku: z.string().min(1).max(40) }),
    outputSchema: z.object({ sku: z.string(), count: z.int().nonnegative() }),
    execute: ({ sku }) => ({ sku, count: 12 }),
  });
  const small = [];
  const reply = { content: [{ type: 'text', text: '12' }], finishReason: { unified: 'stop' } };
  await trace.run(small, () =>
    createAgent({
      tools: { stock },
      model: {
        async doGenerate() {
          return reply;
        },
      },
    }).run('red'),
  );
  results.push({ arm, sample: small });
  assert.deepEqual(small, results.find(r => r.sample).sample);
  for (const history of [10, 300]) {
    const r = await run(m, { n: 16, pad: 59000, prior: true, history });
    results.push({ arm, history, checks: r.log.map(t => [t.kind, t.bytes, t.reads]), sent: r.sends });
  }
  const controller = new AbortController();
  const cancelled = createAgent({
    tools: { stock },
    model: {
      async doGenerate({ abortSignal }) {
        controller.abort();
        abortSignal.throwIfAborted();
      },
    },
  });
  await assert.rejects(cancelled.run('red', { signal: controller.signal }));
  const tools = { stock };
  for (let i = 0; i < 100; i++)
    tools['lookup' + i] = tool({
      description: 'Find stock',
      enabled: true,
      inputSchema: z.object({}),
      outputSchema: z.object(
        Object.fromEntries(Array.from({ length: 30 }, (_, j) => ['inventoryCost' + j, z.number()])),
      ),
      execute: assert.fail,
    });
  const transitions = [],
    sent = [];
  const agent = createAgent({
    tools,
    plugins: [
      {
        id: 'select',
        hooks: {
          beforeGenerate() {
            return { activeTools: Object.keys(tools).slice(0, [1, 45, 101, 45, 1][sent.length]) };
          },
        },
      },
    ],
    model: {
      async doGenerate(o) {
        sent.push(size({ prompt: o.prompt, tools: o.tools }));
        if (sent.length === 5) return reply;
        return {
          content: [{ type: 'tool-call', toolName: 'stock', toolCallId: 'id', input: '{"sku":"red"}' }],
          finishReason: { unified: 'tool-calls' },
        };
      },
    },
  });
  await trace.run(transitions, () => agent.run('red'));
  const modes = transitions.filter(t => t.bytes <= 65536).map(t => t.kind);
  results.push({ arm, modes, sent });
  console.log(arm, modes, small[0].bytes);
  assert.deepEqual(modes, arm === 'A' ? ['full', 'none', 'none', 'none', 'full'] : ['full', 'E', 'none', 'E', 'full']);
}
writeFileSync('results/extra.json', JSON.stringify(results, null, 2) + '\n');
