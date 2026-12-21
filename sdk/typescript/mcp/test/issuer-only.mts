// Compiled and run by scripts/consumer.mjs in an isolated tarball install.
import assert from 'node:assert/strict';
import { createAuth } from '@agent-inside/auth';
import { tool, ToolKind } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

for (const peer of ['@cloudflare/workers-oauth-provider', 'mysql2', '@agent-inside/otel', 'ai', 'zod']) {
  assert.throws(() => import.meta.resolve(peer), { code: 'ERR_MODULE_NOT_FOUND' });
}

const resource = 'https://shop.example/mcp';
const issuer = 'https://id.example';
let member = true;
let calls = 0;
const auth = createAuth({
  resource,
  oauth: {
    issuer,
    async verify(token, audience) {
      assert.equal(audience, resource);
      if (token !== 'fixture') return null;
      return { principal: { userId: 'alice' }, credentialVersion: 'v1', scopes: ['read'] };
    },
  },
  async authorize() {
    return member
      ? { accessVersion: 'v1', scopes: ['read'], context: ({ scopes }) => ({ read: scopes.includes('read') }) }
      : null;
  },
});
assert.ok(!('tokens' in auth));
assert.deepEqual((await auth.metadata().json()).authorization_servers, [issuer]);
const stock = tool({
  kind: ToolKind.Read,
  enabled: (ctx: { read: boolean }) => ctx.read,
  description: 'Count bottles',
  execute: () => ({ count: ++calls }),
});
const server = createMcpServer({ name: 'shop', version: '1', tools: { stock }, auth });
const missing = await server.handle(new Request(resource));
assert.equal(missing.status, 401);
assert.equal(missing.headers.get('www-authenticate'), 'Bearer resource_metadata="' + auth.metadataUrl + '"');

for (const mode of ['legacy' as const, { pin: '2026-07-28' as const }]) {
  member = true;
  const client = new Client({ name: 'packed', version: '1' }, { versionNegotiation: { mode } });
  let status;
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(resource), {
        requestInit: { headers: { authorization: 'Bearer fixture' } },
        async fetch(url, init) {
          const response = await server.handle(new Request(url, init));
          status = response.status;
          return response;
        },
      }),
    );
    assert.deepEqual(
      (await client.listTools()).tools.map(t => t.name),
      ['stock'],
    );
    const call = () => client.callTool({ name: 'stock', arguments: {} });
    const before = calls;
    await call();
    assert.equal(calls, before + 1);
    member = false;
    await assert.rejects(call());
    assert.equal(status, 403);
    assert.equal(calls, before + 1);
  } finally {
    await client.close();
  }
}

// The resource Worker uses a private binding and needs no issuer SDK.
const { cloudflare } = await import('@agent-inside/auth/cloudflare');
let writes = 0;
let canApprove = false;
let revoked = false;
let revokeOnApproval = false;
const oauth = cloudflare({
  issuer,
  binding: {
    async validateToken(target, token) {
      assert.equal(target, resource);
      if (revoked) return null;
      return {
        userId: token,
        scope: token === 'writer' ? ['write'] : ['read'],
        audience: token === 'wrong' ? issuer : resource,
        expiresAt: token === 'invalid' ? NaN : Math.floor(Date.now() / 1000) + (token === 'expired' ? -1 : 60),
        props: { credentialVersion: '1', tenantId: 'north', resourceIds: ['a'] },
      };
    },
  },
});
const workers = createAuth({
  resource,
  oauth,
  async authorize({ userId, tenantId }) {
    assert.equal(tenantId, 'north');
    return {
      accessVersion: '1',
      scopes: ['read', 'write'],
      resourceIds: ['a', 'b'],
      context: ({ scopes, resourceIds }) => ({ userId, scopes, resourceIds }),
      ...(canApprove && {
        async consumeApproval() {
          revoked = revokeOnApproval;
          return revokeOnApproval ? 'order-2' : 'order-1';
        },
      }),
    };
  },
});
function check(token: string) {
  return workers.authenticate(new Request(resource, { headers: { authorization: 'Bearer ' + token } }));
}
await Promise.all(
  ['alice', 'bob'].map(async userId => {
    const access = await check(userId);
    assert.ok(!(access instanceof Response));
    assert.deepEqual(access.context, { userId, scopes: ['read'], resourceIds: ['a'] });
  }),
);
for (const token of ['wrong', 'expired', 'invalid']) {
  assert.equal(await oauth.verify(token, resource), null);
  const denial = await check(token);
  assert.ok(denial instanceof Response && denial.status === 401);
}
const book = tool({
  kind: ToolKind.Action,
  enabled: (ctx: { scopes: readonly string[] }) => ctx.scopes.includes('write'),
  description: 'Book',
  preview: () => ({ revision: '1', summary: 'Book', changes: {} }),
  execute: () => ++writes,
});
const worker = createMcpServer({ name: 'shop', version: '1', tools: { book }, auth: workers });
const client = new Client({ name: 'worker', version: '1' });
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { authorization: 'Bearer writer' } },
      fetch: (url, init) => worker.handle(new Request(url, init)),
    }),
  );
  assert.deepEqual((await client.listTools()).tools, []);
  canApprove = true;
  await client.callTool({ name: 'book', arguments: {} });
  assert.equal(writes, 1);
  revokeOnApproval = true;
  await client.callTool({ name: 'book', arguments: {} });
  assert.equal(revoked, true);
  assert.equal(writes, 1);
} finally {
  await client.close();
}
