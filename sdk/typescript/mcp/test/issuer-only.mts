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
assert.ok(!('tokens' in auth) && !('issueToken' in auth));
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
