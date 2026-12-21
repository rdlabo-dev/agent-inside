import { createAgent, tool, type Tools, ToolKind } from '@agent-inside/core';
import { type Provider } from '@agent-inside/core/provider';
import { type ToolContext } from '@agent-inside/core/tools';
import { createAuth, type ResourceAuth, type Grant, type TokenStore } from '@agent-inside/auth';
import { bindTools } from '@agent-inside/core/tools';

import { createMcpServer, type AuthenticatedMcpServerOptions, type McpAuth } from '@agent-inside/mcp';
import { z } from 'zod';

declare const storage: TokenStore;

export const tools = {
  inventory: tool({
    enabled: true,
    kind: ToolKind.Read,
    description: 'Look up stock',
    outputSchema: z.object({ sku: z.string(), count: z.number() }),
    inputSchema: z.object({ sku: z.string() }),
    execute: ({ sku }, { context }: ToolContext<{ count: number }>) => ({ sku, count: context.count }),
  }),
};
async function authorize() {
  return {
    context: ({ scopes }: Grant) => (scopes.includes('inventory.read') ? { count: 12 } : null),
    scopes: ['inventory.read'] as const,
    accessVersion: '1',
  };
}
const auth = createAuth({ authorize, resource: 'https://example.com/mcp', storage });
const options = { name: 'inventory', version: '1', tools, auth } satisfies AuthenticatedMcpServerOptions<typeof tools>;
export const mcp = createMcpServer(options);

declare const provider: Provider;
export const agent = createAgent({ model: provider, tools });

// @ts-expect-error Only explicitly shared entries exist.
void tools.local;
export const screen = createAgent({
  model: provider,
  tools,
});
const definition = { description: 'Inventory', inputSchema: z.object({ sku: z.string() }) };
export const read = tool({ ...definition, kind: ToolKind.Read, execute: ({ sku }) => sku });
export const write = tool({
  ...definition,
  kind: ToolKind.Action,
  approval: 'not_required',
  execute: () => true,
});
export const proposal = tool({ ...definition, kind: ToolKind.Proposal });

const catalog = { ...tools, read, write } satisfies Tools;
export const bound = bindTools(catalog);
bound.read({ sku: 'red' });
bound.inventory({ sku: 'red' }, { context: { count: 3 } });
// @ts-expect-error A catalog with mixed service requirements still needs inventory context.
bound.inventory({ sku: 'red' });
// @ts-expect-error Adapter callbacks are unavailable on direct calls.
bound.read({ sku: 'red' }, { onActionStart() {} });

// Custom verifiers must handle any requested tool, including unsupported names.
declare const consumeSave: () => Promise<string | undefined>;
const verifier: ResourceAuth<object> = {
  async authenticate() {
    return {
      context: {},
      accessVersion: '1',
      async consumeApproval({ name }) {
        return name === 'save' ? consumeSave() : undefined;
      },
    };
  },
};
verifier satisfies McpAuth<object>;
// @ts-expect-error A verified MCP grant requires an access version.
const incomplete: McpAuth<object> = { authenticate: async () => ({ context: {} }) };
// @ts-expect-error The verifier must resolve scopes before dispatch.
const unresolved: McpAuth<object> = { authenticate: async () => ({ context: {}, accessVersion: '1', scopes: [] }) };
void incomplete;
void unresolved;
