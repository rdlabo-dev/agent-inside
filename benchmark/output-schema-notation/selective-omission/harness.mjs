import { registerHooks } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import assert from 'node:assert/strict';
export const capture = new AsyncLocalStorage();
export const fixtures = JSON.parse(gunzipSync(readFileSync('fixtures/shared.json.gz')));
export function size(v) {
  return Buffer.byteLength(JSON.stringify(v));
}
globalThis.measureGate = value => {
  const log = capture.getStore();
  if (log && value?.prompt) log.push(structuredClone(value));
};
if (!process.env.TIMING)
  registerHooks({
    load(url, ctx, next) {
      const r = next(url, ctx);
      if (/\/dist\/[AD]\/dist\/provider.js$/.test(url))
        r.source = String(r.source).replace(
          'function jsonBytes(value) {',
          'function jsonBytes(value) {globalThis.measureGate(value);',
        );
      return r;
    },
  });
export const sdks = {};
for (const a of 'AD') sdks[a] = await import('../../../dist/' + a + '/dist/index.js');
const answer = { content: [{ type: 'text', text: 'OK' }], finishReason: { unified: 'stop' } };
export function make(c, arm, pad = 0) {
  const { tool, createAgent, memoryStorage } = sdks[arm];
  const counts = { calls: 0, schema: 0, plugins: 0 };
  const defs = c.defs.map((d, i) => ({
    ...d,
    description: (d.description ?? '') + 'x'.repeat(i === c.defs.length - 1 ? pad : 0),
  }));
  const seed = c.prior ? (c.panel === 'catalog' ? 'getShipment' : 'lookup0') : null;
  const standard = (d, io) => ({
    '~standard': {
      version: 1,
      vendor: 'study',
      validate: value => ({ value }),
      jsonSchema: {
        [io]() {
          if (io === 'output') counts.schema++;
          return d;
        },
      },
    },
  });
  const tools = Object.fromEntries(
    defs.map(d => [
      d.name,
      tool({
        enabled: true,
        description: d.description,
        inputSchema: d.input ? standard(d.input, 'input') : z.object({}),
        outputSchema: standard(d.schema, 'output'),
        execute: () =>
          d.name === 'getShipment'
            ? { code: '00' + (61 + Number(c.key.at(-1))), fee: 53 + Number(c.key.at(-1)) * 7 }
            : { code: 'X51' },
      }),
    ]),
  );
  const model = {
    async doGenerate() {
      counts.calls++;
      return answer;
    },
    async doStream() {
      counts.calls++;
      return {
        stream: ReadableStream.from([
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'OK' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: answer.finishReason,
            usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          },
        ]),
      };
    },
  };
  const agent = createAgent({
    tools,
    model,
    ...(c.plugin
      ? {
          plugins: [
            {
              id: 'observer',
              hooks: {
                beforeGenerate() {
                  counts.plugins++;
                },
              },
            },
          ],
        }
      : {}),
  });
  async function run(stream = false) {
    const opts = {};
    if (seed) {
      const storage = memoryStorage(),
        id = 'R' + (731 + Number(c.key.at(-1)));
      let first = true;
      const pre = createAgent({
        tools: { [seed]: tools[seed] },
        model: {
          async doGenerate() {
            if (!first)
              return seed === 'lookup0'
                ? answer
                : { content: [{ type: 'text', text: '確認しました。' }], finishReason: { unified: 'stop' } };
            first = false;
            return {
              content: [
                {
                  type: 'tool-call',
                  toolName: seed,
                  toolCallId: 'old',
                  input: seed === 'lookup0' ? '{}' : JSON.stringify({ id }),
                },
              ],
              finishReason: { unified: 'tool-calls' },
            };
          },
        },
      });
      opts.storage = storage;
      opts.threadId = (
        await pre.run(seed === 'lookup0' ? 'Find code' : '注文' + id + 'の出荷情報を確認して。', { storage })
      ).threadId;
    }
    counts.calls = counts.schema = counts.plugins = 0;
    const log = [];
    let stop = '';
    const q = c.question ?? 'Check';
    try {
      await capture.run(log, () => (stream ? agent.stream(q, opts).result : agent.run(q, opts)));
    } catch (e) {
      if (!e.limitReason) throw e;
      stop = e.limitReason;
    }
    assert.equal(counts.calls, stop ? 0 : 1);
    return { log, stop, ...counts };
  }
  return run;
}
