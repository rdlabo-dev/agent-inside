const scopesSupported = ['workspace.read', 'workspace.write', 'tokens.issue'];
import { createWorkspaceHandler } from '@agent-inside/auth/cloudflare';

import { createMcpServer } from '@agent-inside/mcp';
import { tool } from '@agent-inside/core';
import { z } from 'zod';

const writes = [];
const reserve = tool({
  enabled: ctx => ctx.store === 'inventory' && ctx.canReserve,
  kind: 'action',
  approval: 'required',
  description: 'Reserve stock',
  inputSchema: z.strictObject({ sku: z.string(), qty: z.int().positive() }),
  preview: ({ qty, sku }) => ({
    revision: '1',
    summary: 'Reserve stock',
    changes: { qty: { after: qty }, sku: { after: sku } },
  }),
  execute(input) {
    writes.push(input);
  },
});
const details = tool({ kind: 'read', enabled: false, description: 'Details', execute: () => null });
const list = tool({ kind: 'read', enabled: false, description: 'List', execute: () => null });
const mcp = createMcpServer({ name: 'shop', version: '1', tools: { reserve } });
const records = new Map();
let membership = '1';
const principal = { userId: 'alice', tenantId: 'shop', scopeId: null };
const options = {
  resource: 'https://shop.example:443/mcp/workspace/',
  tokenLifetimes: [90, 30, 7, 'never'],
  scopesSupported,
  requiredScopes: ['workspace.read'],
  managementPath: '/user/mcp',
  consentPage: 'https://app.example/connect',
  mcp: {
    authorization: 'manual',
    async handle(request, access, challenge) {
      const { context, consumeApproval: approve } = access;
      if (request.headers.has('test-catalog')) return mcp.handle(request, access, challenge);
      if (request.headers.has('test-writes')) return Response.json(writes);
      if (request.headers.has('test-step-up')) {
        return (
          (await challenge?.(new Map(Object.entries({ details, list })).get(request.headers.get('test-step-up')))) ??
          new Response(null, { status: 404 })
        );
      }
      if (request.headers.has('test-operation')) {
        const started = Date.now();
        await new Promise(resolve => setTimeout(resolve, 10));
        return Response.json({ started }, { status: 201 });
      }
      if (request.method === 'GET') return Response.json(context);
      const input = await request.json();
      return Response.json({
        approved: !!(await approve?.('reserve', input, {
          revision: '1',
          summary: 'Reserve stock',
          changes: { qty: { after: input.qty } },
        })),
      });
    },
  },
};
const workspace = createWorkspaceHandler(options);
const restricted = createWorkspaceHandler({
  ...options,
  scopesSupported: [...scopesSupported, 'catalog.read', 'catalog.detail'],
});
const readOnly = createWorkspaceHandler({ ...options, scopesSupported: ['workspace.read', 'catalog.read'] });
const shortLived = createWorkspaceHandler({
  ...options,
  tokenLifetimes: [2, 0.25, 14],
});
const invalidDurations = createWorkspaceHandler({
  ...options,
  tokenLifetimes: [0],
});
const runtime = {
  store: {
    async get(key) {
      return records.get(key);
    },
    async list(owner, includeExpiredTokens) {
      return [...records.values()].filter(
        record => includeExpiredTokens || record.expiresAt === null || record.expiresAt > Date.now(),
      );
    },
    async insert(key, owner, data) {
      if (records.has(key)) return false;
      records.set(key, data);
      return true;
    },
    async approve(owner, id) {
      for (const data of records.values())
        if (data.id === id && data.owner === owner && data.approved === false) {
          data.approved = true;
          return true;
        }
      return false;
    },
    async decline(owner, id) {
      for (const [key, data] of records)
        if (data.id === id && data.owner === owner && data.approved === false) return records.delete(key);
      return false;
    },
    async remove(owner, id) {
      for (const [key, data] of records)
        if (data.id === id && (data.owner ?? data.principal?.userId) === owner) return records.delete(key);
      return false;
    },
  },
  async authorize({ userId, scopeId }, limited) {
    const scopes =
      scopeId === 'viewer'
        ? ['workspace.read']
        : scopeId === 'reader'
          ? ['workspace.read', 'tokens.issue']
          : [...scopesSupported, 'catalog.read', 'catalog.detail'];
    return userId === 'alice'
      ? {
          resourceIds: limited ? ['inventory'] : undefined,
          context: ({ resourceIds, scopes: grants }) => ({
            userId,
            store: resourceIds?.[0],
            grants,
            canReserve: grants.includes('catalog.detail') && grants.includes('workspace.write'),
          }),
          stepUp(context, operation) {
            if (operation === details) return ['catalog.detail'];
            if (operation === list) return ['catalog.read'];
            if (operation === reserve && context.store === 'inventory' && !context.canReserve)
              return ['workspace.write', 'catalog.detail'];
          },
          accessVersion: membership,
          scopes,
        }
      : null;
  },
};
export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path !== workspace.managementPath && !workspace.paths.includes(path))
      return new Response(null, { status: 404 });
    membership = request.headers.get('test-membership') ?? '1';
    const handler = request.headers.has('test-no-store')
      ? readOnly
      : request.headers.has('test-restricted')
        ? restricted
        : request.headers.has('test-invalid')
          ? invalidDurations
          : request.headers.has('test-short')
            ? shortLived
            : workspace;
    let finish;
    const response = await handler.handle(request, {
      authorize: principal => runtime.authorize(principal, handler === restricted),
      store:
        handler === readOnly
          ? undefined
          : {
              ...runtime.store,
              recordTokenUse(id, at) {
                const mode = request.headers.get('test-operation');
                if (mode === 'throw') throw new Error('unavailable');
                if (mode === 'reject') return Promise.reject(new Error('unavailable'));
                const record = records.get('token:' + id);
                // This write can only settle after the handler returns its response.
                if (mode === 'slow') {
                  return new Promise(resolve => {
                    finish = () => {
                      record.lastUsedAt = at;
                      resolve();
                    };
                  });
                }
                record.lastUsedAt = at;
                if (mode === 'expire') record.expiresAt = at;
                return Promise.resolve();
              },
            },
      kv: env.OAUTH_KV,
      executionCtx: ctx,
      principal:
        request.headers.get('test-session') === 'alice'
          ? { ...principal, scopeId: request.headers.get('test-scope') }
          : undefined,
    });
    finish?.();
    return response;
  },
};
