import { createMcpServer } from '@agent-inside/mcp';
import { tool, ToolKind, type ToolContext } from '@agent-inside/core';
import { z } from 'zod';

const stock = tool({
  kind: ToolKind.Read,
  description: 'stock',
  inputSchema: z.object({}),
  execute: (_, { context }: ToolContext<{ tenant: string }>) => context.tenant,
});
const tools = { stock };
async function authorize({ tenantId }: import('@agent-inside/auth').Principal) {
  return {
    context: () => (tenantId ? { tenant: tenantId } : null),
    scopes: ['inventory.read'],
    accessVersion: '1',
  };
}
import { createAuth, type TokenStore, type OAuthVerifier } from '@agent-inside/auth';
declare const storage: TokenStore, oauth: OAuthVerifier;
// @ts-expect-error Personal tokens require a resource.
createAuth({ authorize, storage });
// @ts-expect-error OAuth requires a resource.
createAuth({ authorize, oauth });
// @ts-expect-error A resource alone cannot verify credentials.
createAuth({ authorize, resource: 'https://example.test/mcp' });
// @ts-expect-error Delegation requires a token store.
createAuth({ authorize, resource: 'https://example.test/mcp', oauth, activeScopes: async () => [] });

const auth = createAuth({ resource: 'https://shop.example/mcp', oauth, authorize });
createMcpServer({ name: 'shop', version: '1', tools, auth });
const missing = createAuth({
  resource: 'https://shop.example/mcp',
  oauth,
  authorize: async () => ({ context: () => ({}), scopes: ['inventory.read'], accessVersion: '1' }),
});
// @ts-expect-error The verifier must supply the tenant required by the tool.
createMcpServer({ name: 'shop', version: '1', tools, auth: missing });
