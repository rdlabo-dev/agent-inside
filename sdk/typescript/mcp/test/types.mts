import { ToolKind, createAgent, type Tools, tool } from '@agent-inside/core';
import { type Provider } from '@agent-inside/core/provider';
import { type ToolContext } from '@agent-inside/core/tools';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';

type Services = { inventory: { count(wine: string): number } };
const inputSchema = z.strictObject({ wine: z.string() });
const Permission = { InventoryRead: 'inventory.read' } as const;

const stock = tool({
  enabled: true,
  kind: ToolKind.Read,
  title: 'Stock',
  description: 'Count bottles',
  inputSchema,
  execute: ({ wine }, { context }: ToolContext<Services>) => context.inventory.count(wine),
});
const { inventory } = { inventory: stock };
const propose = tool({ enabled: true, kind: ToolKind.Proposal, description: 'Propose', inputSchema });
const mcp = createMcpServer({
  name: 'inventory',
  version: '1',
  pageSize: 20,
  title: 'Wine shop',
  description: 'Manage inventory',
  websiteUrl: 'https://shop.example/',
  icons: [{ src: 'https://shop.example/shop.png', theme: 'light' }],
  tools: { inventory, propose },
  toolMetadata: new Map([
    [inventory, { icons: [{ src: 'https://shop.example/wine.png' }], _meta: { 'shop.example/category': 'wine' } }],
  ]),
});
declare const request: Request;
declare const context: Services;
const extraAccess = { context, allowedTools: ['inventory'] };
// @ts-expect-error Only the active access contract is accepted through variables.
mcp.handle(request, extraAccess);
mcp.handle(request, { context }) satisfies Promise<Response>;
// @ts-expect-error OAuth grants must be resolved before calling the server.
mcp.handle(request, { context, scopes: [Permission.InventoryRead] });

// @ts-expect-error Server registration requires a tool map.
createMcpServer({ name: 'shop', version: '1' });
// @ts-expect-error Omit optional metadata instead of sending null.
createMcpServer({ name: 'shop', version: '1', tools: { inventory }, title: null });
const inventoryOnly = createMcpServer({ name: 'inventory', version: '1', tools: { inventory } });

inventoryOnly.handle(request, { context });

inventoryOnly.handle(request, {
  context,
  async consumeApproval({ name, input, preview }) {
    [name, input, preview.revision] satisfies [string, unknown, string];
    return undefined;
  },
});
// @ts-expect-error Inventory services are required.
mcp.handle(request, { context: {} });
// @ts-expect-error Even a known name cannot override availability.
mcp.handle(request, { context, allowedTools: ['propose'] });

// @ts-expect-error Unbound SDK-style handlers are not portable operations.
createMcpServer({ name: 'inventory', version: '1', tools: { raw: { inputSchema, execute: () => 1 } } });

import { bindTools } from '@agent-inside/core/tools';
const price = tool({
  enabled: true,
  kind: ToolKind.Read,
  description: 'Price',
  inputSchema,
  execute: ({ wine }, { context }: ToolContext<{ prices: Record<string, number> }>) => context.prices[wine],
});
const tools = { inventory, price };
const combined = createMcpServer({ name: 'shop', version: '1', tools });
const services = { ...context, prices: { red: 2 } };
combined.handle(request, { context: services });
// @ts-expect-error The price service is required as well.
combined.handle(request, { context });
const [first] = Object.values(bindTools(tools));
// @ts-expect-error no public adapter entry point
first.execute({}, { context });

import { createAuth } from '@agent-inside/auth';

const auth = createAuth({
  resource: 'https://app.example/mcp',
  oauth: { issuer: 'https://issuer.example', verify: async () => null },
  authorize: async () => ({
    context: ({ scopes }) => (scopes.includes(Permission.InventoryRead) ? context : null),
    scopes: [Permission.InventoryRead],
    accessVersion: '1',
  }),
});
import type { AuthenticatedMcpServerOptions } from '@agent-inside/mcp';
const protectedTools = { inventory };
const configured = {
  name: 'shop',
  version: '1',
  tools: protectedTools,
  auth,
} satisfies AuthenticatedMcpServerOptions<typeof protectedTools>;
const protectedServer = createMcpServer(configured);
declare const mixedAccess: { context: Services; scopes: readonly string[] } | { context: Services };
// @ts-expect-error Every member of the access union must be ready for dispatch.
mcp.handle(request, mixedAccess);
// @ts-expect-error Authentication requires a credential verifier.
createAuth({
  authorize: async () => ({
    context: ({ scopes }) => (scopes.includes(Permission.InventoryRead) ? context : null),
    scopes: [],
    accessVersion: '1',
  }),
});

protectedServer.handle(request);
// @ts-expect-error Bearer approval callbacks must come from the authenticated grant.
protectedServer.handle(request, { consumeApproval: async () => 'key' });
// @ts-expect-error The authenticator owns the service context and grants.
protectedServer.handle(request, { context });
const missing = createAuth({
  resource: 'https://app.example/mcp',
  oauth: { issuer: 'https://issuer.example', verify: async () => null },
  authorize: async () => ({ context: () => ({}), scopes: [], accessVersion: '1' }),
});
// @ts-expect-error Required services cannot be omitted.
createMcpServer({ name: 'shop', version: '1', tools: { inventory }, auth: missing });

declare const storage: import('@agent-inside/auth').TokenStore;
const personal = createAuth({
  resource: 'https://app.example/mcp',
  storage,
  authorize: async () => ({
    context: ({ scopes }) => (scopes.includes(Permission.InventoryRead) ? context : null),
    scopes: [Permission.InventoryRead],
    accessVersion: '1',
  }),
});
personal.tokens.list({ userId: 'alice', tenantId: 'org', scopeId: 'shop' });

// One context for chat and MCP, preserving the map keys and transformed input.
type Staff = { member: { canRead: boolean }; shop: string };
const shared = {
  wines: tool({
    kind: ToolKind.Read,
    description: 'Count bottles',
    enabled: ({ member }) => member.canRead,
    inputSchema: z.object({ qty: z.string().transform(Number) }),
    execute: ({ qty }, { context }) => context.shop + qty.toFixed(),
  }),
} satisfies Tools<Staff>;
declare const model: Provider;
declare const staff: Staff;
const agent = createAgent({ model, tools: shared });
const server = createMcpServer({ name: 'shop', version: '1', tools: shared });
agent.run('stock', { context: staff });
server.handle(request, { context: staff });
// @ts-expect-error The model and MCP use the same host context.
agent.run('stock', { context });
// @ts-expect-error The server needs the same staff context.
server.handle(request, { context });
// @ts-expect-error Chat rejects legacy grant lists too.
agent.run('stock', { context: staff, allowedTools: ['wines'] });
// @ts-expect-error Metadata is keyed by the registered tool, never a repeated name.
createMcpServer({ name: 'shop', version: '1', tools: shared, toolMetadata: new Map([['wine', {}]]) });
// @ts-expect-error A different host cannot supply this tool's required services.
shared satisfies Tools<Services>;
// @ts-expect-error Availability must be synchronous.
tool({ kind: ToolKind.Read, description: 'Invalid', inputSchema, enabled: async () => true, execute: () => 1 });

const directTools = bindTools(tools, { preview: true });
directTools.inventory({ wine: 'red' }, { context }) satisfies Promise<number>;
const boundServer = createMcpServer({ name: 'shop', version: '1', tools: directTools });
boundServer.handle(request, { context: services });
// @ts-expect-error Bound servers still need every service.
boundServer.handle(request, { context });
const boundAgent = createAgent({ model, tools: directTools });
boundAgent.run('stock', { context: services });
// @ts-expect-error Bound agents still need every service.
boundAgent.run('stock', { context });
declare const sdk: Parameters<typeof mcp.register>[0];
const httpAccess = { context, challenge: async () => undefined };
mcp.handle(request, httpAccess);
// @ts-expect-error Only HTTP can deliver a challenge.
mcp.register(sdk, httpAccess);
