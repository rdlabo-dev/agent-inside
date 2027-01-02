import { trace, sdk, size } from './trace.mjs';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const modes = await Promise.all([...'ABC'].map(sdk));
function schema(i, j) {
  const field = k => {
    let s = { type: 'string', description: ['Total', '取引額', '店舗 ID', '📦'][i % 4].repeat([1, 2, 6][i % 3]) };
    if (i % 5 === 1 && j % 2) s.enum = ['USD', 'CAD'];
    if (i % 5 === 2 && j % 2) s.pattern = '[a-z]';
    if (i % 5 === 3 && j % 2) s = { oneOf: [s, { type: 'boolean' }] };
    if (k % 4 < i % 4) s = { anyOf: [s, { type: 'null' }] };
    return s;
  };
  const group = p => ({
    type: 'object',
    properties: p,
    required: Object.keys(p).filter((_, k) => k % 5 >= i % 5),
    additionalProperties: false,
  });
  const part = (s, k) => {
    for (let d = 0; d < i % 3; d++) s = group({ ['parent' + k + d]: s });
    for (let d = 0; d < i % 4; d++) s = { type: 'array', items: s };
    return s;
  };
  const fields = Object.fromEntries(
    Array.from({ length: [1, 4, 8, 16][i % 4] }, (_, k) => ['net.' + k, i % 2 ? field(k) : part(field(k), k)]),
  );
  return i % 2 ? part(group(fields), '') : group(fields);
}
const text = {
  content: [{ type: 'text', text: 'OK' }],
  finishReason: { unified: 'stop' },
  usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
};
export async function run(
  m,
  {
    n = 1,
    i = 0,
    pad = 0,
    q = 5,
    stream = false,
    active = n,
    prior = false,
    history = 0,
    budget,
    override,
    hidden = false,
    cancel = false,
  } = {},
) {
  const { tool, createAgent, memoryStorage } = m;
  const log = [],
    sends = [],
    storage = memoryStorage();
  let hooks = 0,
    seed = prior;
  const tools = Object.fromEntries(
    Array.from({ length: n }, (_, j) => {
      const raw = override ?? schema(i, j);
      const outputSchema =
        prior && j === 0
          ? z.object({ code: z.string() })
          : {
              '~standard': {
                version: 1,
                vendor: 'fixture',
                validate: value => ({ value }),
                jsonSchema: { output: () => raw },
              },
            };
      return [
        'lookup' + j,
        tool({
          description: 'Find transaction.' + 'x'.repeat(j === n - 1 ? pad : 0),
          enabled: !(hidden && j === n - 1),
          inputSchema: z.object({}),
          outputSchema,
          execute: () => ({ code: 'X51' }),
        }),
      ];
    }),
  );
  const model = {
    async doGenerate(o) {
      if (seed && seed-- === 2)
        return {
          content: [{ type: 'tool-call', toolCallId: 'one', toolName: 'lookup0', input: '{}' }],
          finishReason: { unified: 'tool-calls' },
        };
      if (!seed && seed !== 0) sends.push(size({ prompt: o.prompt, tools: o.tools }));
      return text;
    },
    async doStream(o) {
      sends.push(size({ prompt: o.prompt, tools: o.tools }));
      return {
        stream: ReadableStream.from([
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'OK' },
          { type: 'text-end', id: '1' },
          { type: 'finish', finishReason: text.finishReason, usage: text.usage },
        ]),
      };
    },
  };
  const agent = createAgent({
    model,
    tools,
    ...(active < n
      ? {
          plugins: [
            {
              id: 'limit',
              hooks: {
                beforeGenerate() {
                  hooks++;
                  return { activeTools: Object.keys(tools).slice(0, active) };
                },
              },
            },
          ],
        }
      : {}),
  });
  const opts = {};
  if (prior) {
    seed = 2;
    opts.threadId = (
      await createAgent({ model, tools: { lookup0: tools.lookup0 } }).run(
        'Find code' + ' Earlier transaction report.'.repeat(history),
        { storage },
      )
    ).threadId;
    opts.storage = storage;
    seed = false;
    hooks = 0;
  }
  if (budget !== undefined) opts.tokenBudget = budget;
  if (cancel) opts.signal = AbortSignal.abort();
  let error;
  await trace.run(log, async () => {
    try {
      const question = 'x'.repeat(q);
      await (stream ? agent.stream(question, opts).result : agent.run(question, opts));
    } catch (e) {
      error = e.limitReason ?? e.name;
      if (!e.limitReason && !cancel) throw e;
    }
  });
  return { log, sends, hooks, error };
}
if (import.meta.main) {
  const rows = [];
  async function block(name, args) {
    const answers = [];
    for (const [idx, m] of modes.entries()) {
      const r = await run(m, args);
      const arm = 'ABC'[idx];
      answers.push(r);
      rows.push({ name, arm, args, ...r });
      assert(r.log.length <= 6);
      assert(r.sends.every(n => n <= 65536));
      if (r.sends.length) assert.equal(r.log.at(-1).bytes, r.sends[0]);
    }
    for (const a of answers.slice(1)) {
      assert.equal(a.error, answers[0].error);
      if (answers[0].log[0]?.bytes <= 65536) assert.deepEqual(a, answers[0]);
    }
    return answers;
  }
  for (const n of [1, 4, 8, 16, 32, 64, 128]) {
    for (let i = 0; i < 12; i++) await block('grid' + n + '-' + i, { n, i });
  }
  for (const prior of [false, true])
    for (const target of [32768, 49152, 57344, 61440, 64512, 65535, 65536, 65537, 69632, 73728, 81920, 98304, 131072]) {
      const args = { n: 16, i: 0, prior };
      const pad = target - (await run(modes[0], args)).log[0].bytes;
      const r = await block('pad' + target + '-' + prior, { ...args, pad });
      assert.equal(r[0].log[0].bytes, target);
    }
  for (const q of [16383, 16384, 16385]) {
    const a = await block('question' + q, { q });
    assert.equal(a[0].error, q > 16384 ? 'request_size' : undefined);
  }
  for (const stream of [true, false]) {
    const a = await block('plugin' + stream, { stream, n: 64, active: 4, i: 1 });
    assert.equal(a[0].hooks, 1);
    await block('hidden' + stream, { stream, n: 32, i: 3, hidden: true });
    await block('cancel' + stream, { stream, cancel: true });
  }
  writeFileSync('results/raw/offline.json.gz', gzipSync(JSON.stringify(rows)));
  console.log(rows.length);
}
