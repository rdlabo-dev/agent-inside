import { expect, expectTypeOf, it } from 'vitest';
import { tool } from './registry.js';
import { ToolKind } from './define.js';
import type { ToolContext } from '../types/tool.js';
import { z } from 'zod';
import { bindTools } from './binding.js';

it('only exposes the current display name from the calling request', async () => {
  const { selected: read } = bindTools({
    selected: tool({
      kind: ToolKind.Read,
      description: 'Read the selected name',
      execute(_, { context }: ToolContext<{ name: string | null }>) {
        return { name: context.name };
      },
    }),
  });
  const context = { name: 'East', secret: 'private' };
  expect(await read({}, { context })).toEqual({ name: 'East' });
  expect(await read({}, { context: { name: null } })).toEqual({ name: null });
  // @ts-expect-error trusted context cannot be supplied in input
  await expect(read({ name: 'Other' }, { context })).rejects.toThrow(/Invalid arguments/);
});
it('projects only the exact turn from the current history', async () => {
  const context = {
    rows: new Map([
      [0, { count: 1, secret: 'private' }],
      [3, { count: 2, secret: 'private' }],
    ]),
  };
  const { recall: read } = bindTools({
    recall: tool({
      kind: ToolKind.Read,
      description: 'Explain a past count',
      inputSchema: z.strictObject({ readTurn: z.int().nonnegative().nullable() }),
      execute({ readTurn }, { context: ctx }: ToolContext<typeof context>) {
        return readTurn === null ? 'Unavailable' : (ctx.rows.get(readTurn)?.count ?? 'Unavailable');
      },
    }),
  });
  const run = (readTurn: number | null) => read({ readTurn }, { context });
  expect(await run(0)).toBe(1);
  expect(await run(3)).toBe(2);
  expect(await run(null)).toBe('Unavailable');
  expect(await run(2)).toBe('Unavailable');
  await expect(run(-1)).rejects.toThrow(/Invalid arguments/);
  expect(await read({ readTurn: 3 }, { context: { rows: new Map() } })).toBe('Unavailable');
});

it('formats the resolved value of an asynchronous projection', async () => {
  const context = { rows: new Map([[0, 12]]) };
  const recall = tool({
    kind: ToolKind.Read,
    description: 'Recall count',
    inputSchema: z.strictObject({ readTurn: z.int() }),
    async execute({ readTurn }, { context: ctx }: ToolContext<typeof context>) {
      return { count: ctx.rows.get(readTurn) ?? 0 };
    },
  });
  const { recall: read } = bindTools({ recall });
  const result = await read({ readTurn: 0 }, { context });
  expectTypeOf(recall).toMatchTypeOf<import('./registry.js').PortableRead<typeof context, { count: number }>>();
  expect(result).toEqual({ count: 12 });
});
