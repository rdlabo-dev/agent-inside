import { type as ark } from 'arktype';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { McpServer, InMemoryTransport } from '@modelcontextprotocol/server';
import { createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';
import { createMcpServer } from '@agent-inside/mcp';
import { tables, booking, bookingCalls, calls } from './tools.ts';

let received;
const converted = tool({
  id: 'seats',
  description: 'Include the host in the party size',
  enabled: true,
  inputSchema: z.object({ guests: z.int().transform(n => n + 1) }),
  outputSchema: z.object({ seats: z.number().transform(String).pipe(z.string()) }),
  execute({ guests }, { signal }) {
    received = signal;
    return { seats: guests };
  },
});
assert.throws(
  () => createMcpServer({ name: 'venue', version: '1', tools: { converted, alias: converted } }),
  /Duplicate tool id/,
);
// Filtering this agent's catalog must not affect the same app function or MCP.
const hooks = [];
function beforeGenerate({ tools }) {
  hooks.push(tools.map(t => t.name));
  return { activeTools: [] };
}
const agent = createAgent({
  model: {
    async doGenerate({ tools }) {
      assert.deepEqual(tools, []);
      return { content: [{ type: 'text', text: 'Skipped' }] };
    },
  },
  tools: { converted },
  plugins: [{ id: 'skip', hooks: { beforeGenerate } }],
});
assert.equal((await agent.run('Skip the lookup')).output, 'Skipped');
const direct = await converted({ guests: 2 });
assert.deepEqual(hooks, [['converted']]);
assert.deepEqual(direct, { seats: '3' });

const invalid = tool({
  description: 'Invalid service response',
  enabled: true,
  inputSchema: z.object({}),
  outputSchema: ark({ count: 'number' }),
  execute: () => ({ count: 'private' }),
});

for (const mode of ['legacy', { pin: '2026-07-28' }]) {
  calls.length = 0;
  const context = { allowed: true };
  const rendered = [];
  let app = createMcpServer({
    name: 'venue',
    version: '1',
    tools: { tables, booking, invalid, converted },
    toolOptions: {
      tables: {
        content(value) {
          rendered.push(structuredClone(value));
          value.privateNote = 'renderer secret';
          throw new Error('display failed');
        },
      },
    },
  });
  const url = new URL('https://demo.test/mcp');
  const client = new Client({ name: 'local', version: '1' }, { versionNegotiation: { mode } });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        fetch: (url, init) => app.handle(new Request(url, init), { context }),
      }),
    );
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ['booking', 'converted', 'invalid', 'tables']);
    received = undefined;
    const seats = await client.callTool({ name: 'converted', arguments: { guests: 2 } });
    assert.deepEqual(seats.structuredContent, direct);
    assert.deepEqual(hooks, [['converted']]);
    assert.ok(received instanceof AbortSignal);
    const info = tools.find(t => t.name === 'tables');
    assert.equal(info.inputSchema.properties.guests.type, 'integer');
    assert.equal(info.outputSchema.properties.times.items.type, 'string');
    assert.equal(info.outputSchema.properties.totalJPY.type, 'integer');
    const lookup = await client.callTool({ name: 'tables', arguments: { guests: 4 } });
    assert.deepEqual(lookup.structuredContent, { times: ['19:00', '20:00'], totalJPY: 20000 });
    assert.deepEqual(rendered, [lookup.structuredContent]);
    assert.doesNotMatch(JSON.stringify(info.outputSchema), /privateNote/);
    assert.deepEqual(JSON.parse(lookup.content[0].text), lookup.structuredContent);
    assert.ok((await client.callTool({ name: 'tables', arguments: { guests: '4' } })).isError);
    assert.deepEqual(calls, [4]);
    const before = bookingCalls;
    const current = () => client.callTool({ name: 'booking', arguments: {} });
    assert.deepEqual((await current()).structuredContent, mode === 'legacy' ? { result: ['19:00'] } : ['19:00']);
    assert.equal(bookingCalls, before + 1);
    const failed = await client.callTool({ name: 'invalid', arguments: {} });
    assert.equal(failed.isError, true);
    assert.equal(failed.structuredContent, undefined);
    assert.ok(!JSON.stringify(failed).includes('private'));
    context.allowed = false;
    await assert.rejects(current, { code: -32602 });
    assert.equal(bookingCalls, before + 1);
    assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(), ['converted', 'invalid', 'tables']);
    app = createMcpServer({ name: 'venue', version: '1', tools: { booking } });
    assert.deepEqual((await client.listTools()).tools, []);
    await assert.rejects(current, { code: -32602 });
    const denied = await app.handle(new Request(url, { headers: { origin: 'https://wrong.test' } }), {
      context,
    });
    assert.equal(denied.status, 403);
  } finally {
    await client.close();
  }
  console.log('TypeScript MCP passed', mode);
}

// Register before connecting a caller-scoped server. The host keeps its own tools.
{
  const context = { allowed: true };
  const server = new McpServer({ name: 'existing', version: '1' });
  server.registerTool('native', {}, () => ({ content: [{ type: 'text', text: 'original' }] }));
  const app = createMcpServer({ name: 'venue', version: '1', tools: { converted, booking } });
  app.register(server, { context });
  assert.throws(() => app.register(server, { context }), /already registered/);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'local', version: '1' });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(), ['booking', 'converted', 'native']);
    assert.equal((await client.callTool({ name: 'native', arguments: {} })).content[0].text, 'original');
    assert.deepEqual(
      (await client.callTool({ name: 'converted', arguments: { guests: 2 } })).structuredContent,
      direct,
    );
    context.allowed = false;
    assert.ok((await client.callTool({ name: 'booking', arguments: {} })).isError);
  } finally {
    await client.close();
    await server.close();
  }
}
