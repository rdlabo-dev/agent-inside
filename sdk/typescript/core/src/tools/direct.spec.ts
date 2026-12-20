import { it, expect, expectTypeOf } from 'vitest';
import { z } from 'zod';
import { bindTools } from './binding.js';
import { ToolKind } from './contract.js';
import { tool } from './registry.js';
import type { ToolContext } from '../types/tool.js';

it('infers direct input before transforms and output after transforms', async () => {
  const inputSchema = z.object({ id: z.string().transform(Number) });
  const read = tool({
    kind: ToolKind.Read,
    description: 'Read',
    inputSchema,
    outputSchema: z.number().transform(String),
    execute: ({ id }, { context }: ToolContext<{ offset: number }>) => id + context.offset,
  });
  const update = tool({
    kind: ToolKind.Action,
    description: 'Rename',
    inputSchema,
    approval: 'not_required',
    preview: () => ({ revision: '1', summary: 'Rename', changes: {} }),
    execute: ({ id }) => ({ id, secret: 1 }),
    toModelOutput: ({ id }) => ({ id }),
    outputSchema: z.object({ id: z.number().transform(String) }),
  });
  const tools = bindTools({ read, update }, { preview: true });
  const context = { offset: 1 };
  const input = { id: '7' };
  const value = await tools.read(input, { context });
  expectTypeOf(value).toEqualTypeOf<string>();
  expect(value).toBe('8');
  const { hash } = await tools.update.preview(input, { context: {} });
  const result = await tools.update(input, { context: {}, hash });
  if (result.status === 'completed' && 'output' in result) {
    expectTypeOf(result.output).toEqualTypeOf<{ id: string }>();
  }
  expect(result).toEqual({ status: 'completed', output: { id: '7' } });
  const typeErrors = async () => {
    // @ts-expect-error transformed input is private to the handler
    await tools.read({ id: 7 }, { context });
    // @ts-expect-error missing read context
    await tools.read(input, { context: {} });
    // @ts-expect-error preview hash is required
    await tools.update(input, { context });
    // @ts-expect-error sharing the binding preserves its required hash
    await bindTools(tools).update(input, { context });
    // @ts-expect-error reads cannot match a preview
    await tools.read.execute(input, { context, hash });
    // @ts-expect-error no preview on reads
    await tools.read.preview(input, { context });
  };
  void typeErrors;
});

it('requires a preview on all actions when the flag is set', () => {
  const fast = tool({ kind: ToolKind.Action, description: 'Fast', approval: 'not_required', execute: () => 1 });
  const { fast: immediate } = bindTools({ fast });
  const options = { context: {}, hash: 'stale' };
  const invalid = async () => {
    // @ts-expect-error immediate actions cannot match a preview
    await immediate({}, options);
    // @ts-expect-error adapter execution has the same restriction
    await immediate.execute({}, options);
  };
  void invalid;
  // @ts-expect-error cannot bind an immediate action without a preview
  expect(() => bindTools({ fast }, { preview: true })).toThrow(/fast/);
});

it('infers an inline tool without requiring services', async () => {
  const tools = bindTools({
    count: tool({ kind: ToolKind.Read, enabled: true, description: 'Count', execute: () => 1 }),
  });
  expect(await tools.count({}, { context: {} })).toBe(1);
});

it('rejects rebinding and preserves the page result for a runtime flag', async () => {
  const paginate: boolean = Boolean(1);
  const read = tool({
    kind: ToolKind.Read,
    description: 'Read',
    paginate,
    execute: () => Array.from({ length: 10000 }, () => 1),
  });
  const tools = bindTools({ read });
  const result = await tools.read({}, { context: {} });
  expectTypeOf(result).toEqualTypeOf<number[] | { text: string; nextCursor: string | null; restarted: boolean }>();
  expect(result).toHaveProperty('nextCursor');
  // @ts-expect-error rebinding would combine different call signatures
  expect(() => bindTools(tools, { preview: true })).toThrow(/already bound/);
});
