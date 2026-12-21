import { createMcpServer } from '@agent-inside/mcp';
import { tool, ToolKind } from '@agent-inside/core';
import { type ToolContext } from '@agent-inside/core/tools';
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
const auth = createAuth({ resource: 'https://shop.example/mcp', oauth, authorize });
// @ts-expect-error OAuth credentials cannot issue personal tokens.
void auth.tokens;
createMcpServer({ name: 'shop', version: '1', tools, auth });
const missing = createAuth({
  resource: 'https://shop.example/mcp',
  oauth,
  authorize: async () => ({ context: () => ({}), scopes: ['inventory.read'], accessVersion: '1' }),
});
// @ts-expect-error The verifier must supply the tenant required by the tool.
createMcpServer({ name: 'shop', version: '1', tools, auth: missing });

const personal = createAuth({ resource: 'https://shop.example/mcp', storage, authorize });
const listed = await personal.tokens.list({ userId: 'alice' });
// @ts-expect-error listing credentials never exposes the stored principal
void listed[0]?.principal;
// @ts-expect-error credential versions belong to the storage contract
void listed[0]?.credentialVersion;
const raw = { authenticate: async () => ({ context: {}, accessVersion: 'v1', scopes: ['read'] }) };
// @ts-expect-error scopes must be resolved to a context first
const invalid: import('@agent-inside/auth').ResourceAuth<object> = raw;
// @ts-expect-error MCP uses the same restriction
const invalidMcp: import('@agent-inside/mcp').McpAuth<object> = raw;
void [invalid, invalidMcp];
