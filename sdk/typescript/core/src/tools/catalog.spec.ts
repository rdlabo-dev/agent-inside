import { ToolKind } from './define.js';
import { expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { bindTools } from './binding.js';
import { tool, type PortableRead } from './registry.js';
const context = { shop: 'east', allowed: true };
const inputSchema = z.strictObject({});
const base = { kind: ToolKind.Read as const, description: 'stock', inputSchema };
it('types stream consumers against the last yield and validates it before formatting', async () => {
  async function* execute(): AsyncGenerator<number> {
    yield 1;
    yield 12;
  }
  const read = tool({ ...base, execute });
  expectTypeOf(read).toMatchTypeOf<PortableRead<object, number | undefined>>();
  // @ts-expect-error The schema must accept the yielded value.
  tool({ ...base, execute, outputSchema: z.string() });
  const checked = tool({
    ...base,
    execute: async () => execute(),
    outputSchema: z.number().transform(String),
  });
  expectTypeOf(checked).toMatchTypeOf<PortableRead<object, string>>();
  const { checked: operation } = bindTools({ checked });
  expect(await operation({}, { context })).toBe('12');
  tool({
    ...base,
    kind: ToolKind.Action,
    approval: 'not_required',
    execute,
    reply(value) {
      expectTypeOf(value).toEqualTypeOf<number | undefined>();
      return String(value);
    },
    toModelOutput(value) {
      expectTypeOf(value).toEqualTypeOf<number | undefined>();
      return { count: value ?? 0 };
    },
  });
});

it('accepts only an empty argument object when a schema is omitted', async () => {
  const execute = vi.fn(() => ['group']);
  const groups = tool({ kind: ToolKind.Read, description: 'List groups', execute });
  const { groups: read } = bindTools({ groups });
  expect(read!.parameters).toMatchObject({ type: 'object', properties: {}, additionalProperties: false });
  // @ts-expect-error unknown input is rejected before dispatch
  await expect(read({ groupId: 'other' }, { context })).rejects.toThrow(/Invalid arguments/);
  expect(execute).not.toHaveBeenCalled();
  expect(await read({}, { context })).toEqual(['group']);
});
