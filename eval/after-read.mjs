// Compare SDK offers with a scripted next step. Reselection assumes a perfect request for more tools.
import assert from 'node:assert/strict';
import { tool, ToolKind } from '@agent-inside/core';
import { scenarioAgent, sdkOptions } from '../test/model-fixture.mjs';
import { replay } from './replay.mjs';
import { z } from 'zod';
function stock(sku) {
  return { name: 'stock', args: { sku } };
}
function find(name) {
  return { name: 'find', args: { name } };
}
const cases = {
  single: [stock('red')],
  compare: [stock('red'), stock('white')],
  chain: [find('wine'), stock('red')],
  page: [
    { name: 'page', args: {} },
    { name: 'page', args: { cursor: 'next' } },
  ],
  update: [stock('red'), { name: 'reserve', args: { sku: 'red' } }],
  correction: [stock('red'), stock('rose')],
  empty: [find('missing'), { name: 'page', args: {} }],
};
for (const mode of ['all', 'related', 'answer', 'reselect'])
  for (const [id, steps] of Object.entries(cases)) {
    const calls = [];
    let corrected = false;
    function read(name, input, execute) {
      return tool({
        kind: ToolKind.Read,
        description: name,
        inputSchema: z.strictObject(input),
        execute(args) {
          calls.push({ name, args });
          return execute(args);
        },
      });
    }
    const tools = {
      stock: read('stock', { sku: z.string() }, ({ sku }) => {
        if (id === 'correction' && sku === 'red') corrected = stream.steer('Check rose instead');
        return { sku, remaining: 3 };
      }),
      find: read('find', { name: z.string() }, ({ name }) => (name === 'missing' ? [] : [{ sku: 'red' }])),
      page: read('page', { cursor: z.string().optional() }, ({ cursor }) =>
        cursor ? { items: ['rose'] } : { items: ['red'], cursor: 'next' },
      ),
      reserve: tool({
        kind: ToolKind.Action,
        approval: 'not_required',
        description: 'Reserve',
        inputSchema: z.strictObject({ sku: z.string() }),
        execute(args) {
          calls.push({ name: 'reserve', args });
          return { reserved: true };
        },
      }),
      ...Object.fromEntries(
        Array.from({ length: 115 }, (_, i) => [
          'lookup' + i,
          read('lookup' + i, {}, () => assert.fail('unexpected lookup')),
        ]),
      ),
    };

    let bytes = 0,
      generations = 0,
      blocked = false;
    const provider = replay({
      next({ tools }) {
        generations++;
        bytes += Buffer.byteLength(JSON.stringify(tools));
        const step = steps[calls.length];
        if (!step) return { text: 'done' };
        if (tools.some(t => t.name === step.name)) return step;
        blocked = true;
        return { text: 'Need another tool' };
      },
    });
    const model = sdkOptions({
      ...provider,
      model(id) {
        const mock = provider.model(id),
          generate = mock.doGenerate.bind(mock);
        mock.doGenerate = async input => {
          if (!calls.length || mode === 'all') return generate(input);
          const last = calls.at(-1).name;
          // Give related reads the known find → stock relation as an optimistic bound.
          const tools =
            mode === 'related'
              ? input.tools.filter(t => t.name === last || (last === 'find' && t.name === 'stock'))
              : [];
          const result = await generate({ ...input, tools });
          if (!blocked || mode !== 'reselect') return result;
          blocked = false;
          return generate(input);
        };
        return mock;
      },
    });
    const stream = scenarioAgent({ model, tools }).runStreamed(id);
    const result = await stream.result;
    assert.equal(corrected, id === 'correction');
    assert.equal(
      blocked,
      (mode === 'answer' && steps.length > 1) || (mode === 'related' && ['empty', 'update'].includes(id)),
    );
    assert.deepEqual(calls, blocked ? steps.slice(0, -1) : steps);
    assert.equal(result.text, blocked ? 'Need another tool' : id === 'update' ? 'Action completed.' : 'done');
    console.log(JSON.stringify({ id, mode, bytes, generations, blocked }));
  }
