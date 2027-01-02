import { sdk, trace } from './trace.mjs';
import { run } from './offline.mjs';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { writeFileSync } from 'node:fs';
const cases = [];
for (const arm of 'ABC') {
  const m = await sdk(arm),
    { Turn, createAgent, tool } = m;
  assert.equal(Turn.limit_reason(1, 10, 1, 1), 'token_budget');
  assert.equal(Turn.request_omission(2, true, true, true), 'hintedGenerate');
  if (arm !== 'A') {
    const project = x => Turn.typed(JSON.stringify(x));
    const str = { type: 'string' };
    const root = {
      type: 'object',
      properties: {
        'a.b': {
          anyOf: [
            {
              type: 'array',
              items: { type: 'object', properties: { amount: { type: 'number', description: '合計' } } },
            },
            { type: 'null' },
          ],
          description: '注文',
        },
      },
    };
    const rendered = project(root);
    assert(rendered.includes('"a.b"?[] | null.amount?: number // 合計') && rendered.includes(' // 注文'));
    let deep = str;
    for (let i = 0; i < 40; i++) deep = { type: 'array', items: deep };
    const larger = {
      type: 'object',
      properties: { ['long'.repeat(100)]: { type: 'object', properties: { a: str, b: str, c: str } } },
    };
    assert.equal(Turn.typed('{'), undefined);
    for (const x of [
      deep,
      larger,
      { ...str, description: 'x'.repeat(65536) },
      { type: 'object', properties: { x: str }, required: ['y'] },
      { anyOf: [str, { type: 'number' }] },
      ...[
        'allOf',
        'oneOf',
        'pattern',
        'minimum',
        'maximum',
        'enum',
        'format',
        'const',
        'additionalProperties',
        '$ref',
      ].map(k => ({ ...str, [k]: true })),
    ])
      assert.equal(project(x), undefined);
  }
  const plug = await run(m, { n: 32, active: 16, pad: 60000 });
  assert.equal(plug.hooks, 1);
  assert.equal(plug.log[0].hints.length, 16);
  const log = [],
    sends = [];
  let calls = 0;
  const t = tool({
    description: 'Find order',
    enabled: true,
    inputSchema: z.object({}),
    outputSchema: z.object({ amount: z.number() }),
    execute: () => ({ amount: 5 }),
  });
  const model = {
    async doGenerate(o) {
      sends.push(o.tools.length);
      if (sends.length === 5) return { content: [{ type: 'text', text: 'OK' }] };
      return {
        content: [{ type: 'tool-call', toolName: 'orders', toolCallId: 'id', input: '{}' }],
        finishReason: { unified: 'tool-calls' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      };
    },
  };
  const tools = { orders: t };
  for (let j = 0; j < 64; j++)
    tools['lookup' + j] = tool({
      description: 'Get details',
      enabled: true,
      inputSchema: z.object({}),
      outputSchema: z.object(Object.fromEntries(Array.from({ length: 20 }, (_, k) => ['cost' + k, z.number()]))),
      execute: assert.fail,
    });
  const agent = createAgent({
    model,
    tools,
    plugins: [
      {
        id: 'select',
        hooks: {
          beforeGenerate() {
            return { activeTools: Object.keys(tools).slice(0, [1, 65, 2, 65, 1][calls++]) };
          },
        },
      },
    ],
  });
  let stop;
  try {
    await trace.run(log, () => agent.run('Check orders'));
  } catch (e) {
    stop = e.reason ?? e.message;
  }
  cases.push({ arm, sends: [...sends], calls, stop, checks: log.map(x => [x.bytes, x.kind]) });
  await assert.rejects(agent.run('Check orders', { tokenBudget: 1 }), { limitReason: 'token_budget' });
}
console.log(cases.map(c => JSON.stringify(c)));
writeFileSync('results/transitions.json', JSON.stringify(cases, null, 2) + '\n');
