import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { InMemoryServerEventBus, ResourceTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';
import cases from './protocol.json' with { type: 'json' };

const url = new URL('https://demo.test/mcp');
let reads = 0;
let requests = 0;
function lookup(outputSchema, value) {
  return tool({
    description: 'Lookup',
    enabled: true,
    inputSchema: z.object({}),
    outputSchema,
    execute: () => value,
  });
}
const logs = [];
const app = createMcpServer({
  logger: { ...console, debug: entry => logs.push([entry.event, entry.tool]) },
  ...cases.serverInfo,
  toolOptions: {
    region: {
      requestInput(req) {
        requests++;
        return req.inputResponses?.location
          ? undefined
          : {
              resultType: 'input_required',
              inputRequests: { location: { method: 'roots/list', params: {} } },
            };
      },
    },
    listing: { ...cases.toolMetadata, content: () => [{ type: 'resource_link', name: 'menu', uri: 'menu://today' }] },
  },
  extensions: [{ id: 'demo.test/menu', setup() {} }],
  subscriptions: new InMemoryServerEventBus(),
  cacheHints: { 'tools/list': { ttlMs: 500 } },
  instructions: 'Use listing for menu items.',
  configure(server) {
    server.registerResource('menu', 'menu://today', {}, uri => ({ contents: [{ uri: uri.href, text: 'tea' }] }));
    server.registerResource(
      'daily',
      new ResourceTemplate('menu://{day}', {
        list: undefined,
        complete: { day: () => ['today'] },
      }),
      {},
      uri => ({ contents: [{ uri: uri.href, text: 'tea' }] }),
    );
    server.registerPrompt('menu', {}, () => ({ messages: [] }));
  },
  tools: {
    listing: lookup(z.array(z.object({ name: z.string() }).meta({ id: 'Item' })), [{ name: 'tea' }]),
    optional: lookup(z.string().nullable(), null),
    region: tool({
      description: 'Read region',
      enabled: true,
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
    const list = await client.listTools();
    if (mode !== 'legacy') {
      assert.deepEqual(client.getServerCapabilities().extensions['demo.test/menu'], {});
      assert.equal(client.getInstructions(), 'Use listing for menu items.');
    }
    const info = mode === 'legacy' ? client.getServerVersion() : list._meta?.['io.modelcontextprotocol/serverInfo'];
    assert.deepEqual(info, cases.serverInfo);
    if (mode !== 'legacy') assert.equal(list.ttlMs, 500);
    const item = list.tools.find(tool => tool.name === 'listing');
    for (const [key, expected] of Object.entries(cases.toolMetadata)) {
      assert.deepEqual(item[key], key === 'annotations' ? { ...expected, readOnlyHint: true } : expected);
    }
    assert.equal((await client.listResources()).resources[0].name, 'menu');
    assert.equal((await client.listPrompts()).prompts[0].name, 'menu');
    assert.equal((await client.readResource({ uri: 'menu://today' })).contents[0].text, 'tea');
    assert.deepEqual((await client.getPrompt({ name: 'menu' })).messages, []);
    const template = (await client.listResourceTemplates()).resourceTemplates[0].uriTemplate;
    const suggestions = await client.complete({
      ref: { type: 'ref/resource', uri: template },
      argument: { name: 'day', value: 'to' },
    });
    assert.deepEqual(suggestions.completion.values, ['today']);
    if (mode !== 'legacy') {
      const stream = await client.listen({ toolsListChanged: true, resourceSubscriptions: ['menu://today'] });
      assert.equal(stream.honoredFilter.toolsListChanged, true);
      assert.deepEqual(stream.honoredFilter.resourceSubscriptions, ['menu://today']);
      await stream.close();
    }
    for (const [name, value] of Object.entries(cases.results)) {
      const reply = await client.callTool({ name, arguments: {} });
      if (name === 'listing') assert.equal(reply.content[0].type, 'resource_link');
      assert.deepEqual(logs.splice(0), [['read', name]]);
      assert.deepEqual(reply.structuredContent, mode === 'legacy' ? { result: value } : value);
    }
  } finally {
    await client.close();
  }
}
const invalid = structuredClone(cases.request.body);
invalid.params.arguments.extra = true;
const rejected = await app.handle(
  new Request(url, {
    method: 'POST',
    headers: { ...cases.request.headers, 'Mcp-Param-Region': 'East' },
    body: JSON.stringify(invalid),
  }),
);
assert.ok((await rejected.json()).result.isError);
assert.equal(requests, 0);
assert.equal(reads, 0);
const unsupported = structuredClone(cases.request.body);
unsupported.params._meta['io.modelcontextprotocol/clientCapabilities'] = {};
const missing = await app.handle(
  new Request(url, {
    method: 'POST',
    headers: { ...cases.request.headers, 'Mcp-Param-Region': 'East' },
    body: JSON.stringify(unsupported),
  }),
);
assert.equal((await missing.json()).error.code, -32021);
const pending = await app.handle(
  new Request(url, {
    method: 'POST',
    headers: { ...cases.request.headers, 'Mcp-Param-Region': 'East' },
    body: JSON.stringify(cases.request.body),
  }),
);
assert.equal((await pending.json()).result.resultType, 'input_required');
assert.equal(reads, 0);
const retry = structuredClone(cases.request.body);
retry.params.inputResponses = { location: { roots: [] } };
for (const [region, status] of cases.headers) {
  const headers = new Headers(cases.request.headers);
  if (region) headers.set('Mcp-Param-Region', region);
  const response = await app.handle(new Request(url, { method: 'POST', headers, body: JSON.stringify(retry) }));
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
      description: 'Lookup',
      enabled: true,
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
    invalid ? { storage: { load: unexpected, save: unexpected } } : undefined,
  );
  assert.equal(response.status, status, raw);
  assert.deepEqual(questions.slice(before), question === undefined ? [] : [question]);
  assert.deepEqual(effects, []);
}
