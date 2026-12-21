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
  const { hash } = await tools.update.preview(input);
  const result = await tools.update(input, { hash });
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
    await tools.read(input, { context, hash });
    // @ts-expect-error required services cannot be omitted
    await tools.read(input);
    // @ts-expect-error preview mode requires the hash even without services
    await tools.update(input);
    // @ts-expect-error a preview cannot accept a hash, even when passed through options
    await tools.update.preview(input, { hash: undefined });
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
    // @ts-expect-error an unsupported setting is invalid even when explicitly undefined
    await immediate({}, { hash: undefined });
  };
  void invalid;
  // @ts-expect-error cannot bind an immediate action without a preview
  expect(() => bindTools({ fast }, { preview: true })).toThrow(/fast/);
});

it('infers an inline tool without requiring services', async () => {
  const tools = bindTools({
    count: tool({ kind: ToolKind.Read, enabled: true, description: 'Count', execute: () => 1 }),
    labels: tool({
      kind: ToolKind.Read,
      description: 'Labels',
      execute: (_, { context }: ToolContext<Record<string, string>>) => Object.keys(context),
    }),
  });
  expect(await tools.count({})).toBe(1);
  expect(await tools.labels({})).toEqual([]);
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
  const result = await tools.read({});
  expectTypeOf(result).toEqualTypeOf<number[] | { text: string; nextCursor: string | null; restarted: boolean }>();
  expect(result).toHaveProperty('nextCursor');
  // @ts-expect-error rebinding would combine different call signatures
  expect(() => bindTools(tools, { preview: true })).toThrow(/already bound/);
});

it('requires services for both preview and commit even when other tools need none', async () => {
  const save = tool({
    kind: ToolKind.Action,
    description: 'Save',
    approval: 'not_required',
    preview: () => ({ revision: '1', summary: 'Save', changes: {} }),
    execute: (_, { context }: ToolContext<{ shop: string }>) => context.shop,
  });
  const tools = bindTools({ save }, { preview: true });
  const context = { shop: 'east' };
  const { hash } = await tools.save.preview({}, { context });
  expect(await tools.save({}, { context, hash })).toEqual({ status: 'completed' });
  const invalid = async () => {
    // @ts-expect-error the preview requires the shop
    await tools.save.preview({});
    // @ts-expect-error a hash cannot supply the shop
    await tools.save({}, { hash });
    // @ts-expect-error the shop cannot supply the hash
    await tools.save({}, { context });
  };
  void invalid;
});

it('only defaults omitted input on implicit reads and previews', async () => {
  const ping = tool({ description: 'Ping', execute: () => 'ok' });
  const save = tool({
    description: 'Save',
    preview: () => ({ revision: '1', summary: 'Save', changes: {} }),
    execute: () => 1,
  });
  const explicit = tool({ description: 'Explicit', inputSchema: z.object({}), execute: () => 1 });
  const scoped = tool({ description: 'Scoped', execute: (_, { context }: ToolContext<{ id: string }>) => context.id });
  const bound = bindTools({ ping, save }, { preview: true });
  expect(await ping()).toBe('ok');
  expect(await bound.ping()).toBe('ok');
  expect(await bound.save.preview()).toEqual(await bound.save.preview({}));
  expect(bound.save).not.toHaveProperty('hasPreview');
  // @ts-expect-error an explicit schema still takes input
  await expect(explicit()).rejects.toThrow();
  // @ts-expect-error undefined is an explicit input
  await expect(ping(undefined)).rejects.toThrow();
  // @ts-expect-error undefined is an explicit input
  await expect(bound.save.preview(undefined)).rejects.toThrow();
  const invalid = async () => {
    // @ts-expect-error missing required context
    await scoped();
    // @ts-expect-error required hash survives rebinding
    await bindTools(bound).save();
  };
  void invalid;
});

it('preserves omitted input when paging adds an optional cursor', async () => {
  const list = tool({ description: 'List', paginate: true, execute: () => [1, 2] });
  const bound = bindTools({ list });
  expect(await list()).toEqual([1, 2]);
  expect(await bound.list()).toEqual(await list({}));
  // @ts-expect-error an explicit undefined is still invalid
  await expect(bound.list(undefined)).rejects.toThrow();
});
