import assert from 'node:assert/strict';
import test from 'node:test';
import { tool, ToolKind } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';
import { connect, localAuth } from '../../examples/typescript/support/local-auth.mjs';

test('a scoped MCP token never gains extra operations or retains revoked access', async t => {
  let current = ['read', 'detail'];
  const auth = localAuth(async () => ({
    context: ({ scopes }) => ({ read: scopes.includes('read'), details: scopes.includes('detail') }),
    scopes: current,
    credentialVersion: 'login',
    canIssueTokens: true,
    accessVersion: current.join(','),
  }));
  let dispatched = 0;
  const read = enabled =>
    tool({
      enabled,
      kind: ToolKind.Read,
      description: 'Stock',
      inputSchema: z.strictObject({}),
      execute() {
        dispatched++;
        return { stock: 12 };
      },
    });
  const tools = { stock: read(ctx => ctx.read), details: read(ctx => ctx.read && ctx.details) };
  const server = createMcpServer({ name: 'inventory', version: '1', tools, auth });
  for (const scopes of [['read'], ['detail'], ['read', 'detail']]) {
    const client = await connect(server, auth, scopes);
    t.after(() => client.close());
    for (const grants of [['read', 'detail'], ['read'], ['detail'], ['unrelated']]) {
      current = [...grants];
      const granted = scope => scopes.includes(scope) && current.includes(scope);
      const names = granted('read') ? (granted('detail') ? ['stock', 'details'] : ['stock']) : [];
      assert.deepEqual(
        names,
        (await client.listTools()).tools.map(tool => tool.name),
      );
      for (const name of Object.keys(tools)) {
        const before = dispatched;
        const call = () => client.callTool({ name, arguments: {} });
        if (names.includes(name)) {
          assert.deepEqual((await call()).structuredContent, { stock: 12 });
          assert.equal(dispatched, before + 1);
        } else {
          await assert.rejects(call, /Unknown tool/);
          assert.equal(dispatched, before);
        }
      }
    }
    current = ['read', 'detail'];
  }
});
