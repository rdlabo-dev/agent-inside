import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';
import cases from './protocol.json' with { type: 'json' };

const url = new URL('https://demo.test/mcp');
let reads = 0;
function lookup(outputSchema, value) {
  return tool({
    enabled: true,
    description: 'Lookup',
    inputSchema: z.object({}),
    outputSchema,
    execute: () => value,
  });
}
const logs = [];
const app = createMcpServer({
  logger: { ...console, debug: entry => logs.push([entry.event, entry.tool]) },
  name: 'venue',
  version: '1',
  tools: {
    listing: lookup(z.array(z.object({ name: z.string() }).meta({ id: 'Item' })), [{ name: 'tea' }]),
    optional: lookup(z.string().nullable(), null),
    region: tool({
      enabled: true,
      description: 'Read region',
      inputSchema: z.object({ name: z.string().meta({ 'x-mcp-header': 'Region' }) }),
      outputSchema: z.string(),
      execute({ name }) {
        reads++;
        return name;
      },
    }),
  },
});
const version = cases.request.headers['MCP-Protocol-Version'];
for (const mode of ['legacy', { pin: version }]) {
  const client = new Client({ name: 'demo', version: '1' }, { versionNegotiation: { mode } });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(url, { fetch: (url, init) => app.handle(new Request(url, init)) }),
    );
    await client.listTools();
    for (const [name, value] of Object.entries(cases.results)) {
      const reply = await client.callTool({ name, arguments: {} });
      assert.deepEqual(logs.splice(0), [['read', name]]);
      assert.deepEqual(reply.structuredContent, mode === 'legacy' ? { result: value } : value);
    }
  } finally {
    await client.close();
  }
}
for (const [region, status] of cases.headers) {
  const headers = new Headers(cases.request.headers);
  if (region) headers.set('Mcp-Param-Region', region);
  const response = await app.handle(
    new Request(url, { method: 'POST', headers, body: JSON.stringify(cases.request.body) }),
  );
  assert.equal(response.status, status);
  if (status === 400) assert.equal((await response.json()).error.code, -32020);
  assert.equal(reads, status === 200 ? 1 : 0);
}
const questions = [];
const agent = createAgent({
  model: {
    async doGenerate({ prompt }) {
      questions.push(prompt.at(-1).content[0].text);
      return { content: [{ type: 'text', text: 'ok' }] };
    },
  },
});
for (const [method, media, accept, status, mime] of cases.http) {
  const headers = new Headers();
  if (media) headers.set('Content-Type', media);
  if (accept !== null) headers.set('Accept', accept);
  const before = questions.length;
  const response = await agent.handle(
    new Request('https://demo.test/chat', { method, headers, body: media ? '{"question":"hi"}' : undefined }),
  );
  assert.equal(response.status, status, accept);
  if (status === 405) assert.equal(response.headers.get('allow'), 'POST');
  if (mime) assert.equal(response.headers.get('content-type').split(';')[0], mime);
  await response.text();
  assert.equal(questions.length - before, status === 200 ? 1 : 0);
}

const effects = [];
function unexpected() {
  effects.push('unexpected dispatch');
}
const guarded = createAgent({
  model: { doGenerate: unexpected },
  tools: {
    lookup: tool({
      enabled: true,
      description: 'Lookup',
      inputSchema: z.object({}),
      outputSchema: z.number(),
      execute: unexpected,
    }),
  },
});
for (const { body, status, encoding, size, question, repeat } of cases.bodies) {
  const input = repeat ? { question: body.question.repeat(repeat) } : body;
  const raw = typeof input === 'string' ? input : JSON.stringify(input);
  const bytes = Buffer.from(raw.padEnd(size), encoding);
  const invalid = status === 400 || status === 413;
  const headers = { 'content-type': 'application/json', accept: invalid ? 'text/event-stream' : 'application/json' };
  const before = questions.length;
  const response = await (invalid ? guarded : agent).handle(
    new Request('https://demo.test/chat', {
      method: 'POST',
      headers,
      duplex: 'half',
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 8));
          controller.enqueue(bytes.subarray(8));
          controller.close();
        },
      }),
    }),
    invalid ? { storage: { withLock: unexpected, load: unexpected, save: unexpected } } : undefined,
  );
  assert.equal(response.status, status, raw);
  assert.deepEqual(questions.slice(before), question === undefined ? [] : [question]);
  assert.deepEqual(effects, []);
}
