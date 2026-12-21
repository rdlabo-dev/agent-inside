import * as sdk from 'ai';
import { ToolKind } from '../../tools/define.js';
import { tool as sdkTool } from 'ai';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { tool } from '../../tools/registry.js';
import { registerTools } from '../../tools/catalog.js';
import { normalizeTools } from './catalog.js';

const schema = z.object({ q: z.string(), limit: z.number().int().optional() });

it('rejects SDK definitions even when wrapped, gated or lacking an executor', () => {
  const execute = vi.fn();
  for (const definition of [
    sdkTool({ inputSchema: schema }),
    sdkTool({ inputSchema: schema, execute }),
    sdkTool({ inputSchema: schema, execute, needsApproval: true }),
  ]) {
    // @ts-expect-error Raw SDK tools cannot execute in the application.
    expect(() => registerTools({ lookup: definition })).toThrow(/tool/i);
    // @ts-expect-error Retention cannot turn an SDK tool into a portable read.
    expect(() => registerTools({ lookup: { tool: definition } })).toThrow(/read|tool/i);
  }
  expect(execute).not.toHaveBeenCalled();
});

it('offers strict defaulted fields in nested alternatives while retaining local defaults', async () => {
  const inputSchema = z.strictObject({
    scope: z.string().nullable().prefault(null),
    selection: z.strictObject({ active: z.boolean().prefault(false) }).nullable(),
  });
  const catalog = registerTools({
    read: tool({
      kind: ToolKind.Read,
      description: 'Select',
      inputSchema,
      execute: ({ selection }) => String(selection?.active),
    }),
    optional: tool({ kind: ToolKind.Read, description: 'Search', inputSchema: schema, execute: () => '' }),
  });
  const {
    turnTools: [def, optional],
  } = normalizeTools(sdk, catalog);
  expect(def.strict).toBe(true);
  expect(def.parameters).toMatchObject({
    required: expect.arrayContaining(['scope', 'selection']),
    properties: {
      selection: { anyOf: expect.arrayContaining([expect.objectContaining({ required: ['active'] })]) },
    },
  });
  expect(await def.execute({ name: 'read', args: { selection: {} } }, { messages: [] })).toBe('false');
  expect(optional.strict).toBe(false);
});

it('offers the bound input schema without handing the SDK a validator or an executor', () => {
  const inputSchema = z.strictObject({ q: z.string() }).transform(({ q }) => ({ label: q.toUpperCase() }));
  const local = tool({
    kind: ToolKind.Read,
    description: 'Count',
    inputSchema,
    execute: async ({ label }) => label,
  });
  const { sdkTools, turnTools } = normalizeTools(sdk, registerTools({ local }));
  expect(sdkTools.local).not.toHaveProperty('execute');
  expect(sdkTools.local.inputSchema).toMatchObject({
    jsonSchema: turnTools[0].parameters,
    validate: undefined,
  });
  expect(sdkTools.local.strict).toBe(turnTools[0].strict);
});

it('rejects hosted definitions before invoking approval or execution', () => {
  const execute = vi.fn();
  const approve = vi.fn();
  for (const needsApproval of [false, true, approve]) {
    const search = {
      type: 'provider',
      isProviderExecuted: true,
      id: 'sample.search',
      inputSchema: schema,
      args: {},
      needsApproval,
      execute,
    };
    // @ts-expect-error Only app tools can be registered.
    expect(() => registerTools({ search })).toThrow(/Register application tools/);
  }
  expect(approve).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});

it('rejects SDK provider definitions requiring local execution', () => {
  const shell = {
    type: 'provider' as const,
    isProviderExecuted: false as const,
    id: 'sample.shell' as const,
    args: {},
    inputSchema: schema,
    execute: vi.fn(),
  };
  // @ts-expect-error Local handlers must go through the application tool contract.
  expect(() => registerTools({ shell })).toThrow(/Register application tools/);
  expect(shell.execute).not.toHaveBeenCalled();
});
