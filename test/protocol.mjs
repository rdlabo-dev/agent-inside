import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
  createMcpHandler,
  InMemoryServerEventBus,
  InMemoryTransport,
  McpServer,
  ResourceTemplate,
} from '@modelcontextprotocol/server';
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
const bus = new InMemoryServerEventBus();
let wrapped = false;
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
  extensions: [
    {
      id: 'demo.test/menu',
      setup(ctx) {
        ctx.setRequestHandler('demo.test/menu/status', { params: z.object({}) }, () => ({
          _meta: { 'demo.test/status': 'open' },
        }));
        ctx.use('demo.test/menu/status', (request, context, next) => {
          wrapped = true;
          return next(request, context);
        });
        ctx.mcp.registerResource('special', 'menu://special', {}, uri => ({
          contents: [{ uri: uri.href, text: 'coffee' }],
        }));
        ctx.mcp.registerTool('special', { description: 'Special', inputSchema: z.object({}) }, () => ({
          content: [{ type: 'text', text: 'coffee' }],
        }));
      },
    },
  ],
  subscriptions: bus,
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
async function post({ headers, body }) {
  const response = await app.handle(new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }));
  if (response.headers.get('content-type').includes('text/event-stream')) {
    return JSON.parse(
      (await response.text())
        .split('\n')
        .find(line => line.startsWith('data:'))
        .slice(5),
    );
  }
  return response.json();
}
const legacyList = (await post(cases.legacyList)).result;
assert.ok(!('ttlMs' in legacyList || 'cacheScope' in legacyList));
const status = await post(cases.extensionRequest);
assert.equal(status.result._meta['demo.test/status'], 'open');
assert.ok(wrapped);
for (const mode of ['legacy', { pin: version }]) {
  const client = new Client({ name: 'demo', version: '1' }, { versionNegotiation: { mode } });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(url, { fetch: (url, init) => app.handle(new Request(url, init)) }),
    );
    const list = await client.listTools();
    if (mode === 'legacy') {
      const { tools, resources, prompts } = client.getServerCapabilities();
      assert.ok(!tools.listChanged && !resources.listChanged && !resources.subscribe && !prompts.listChanged);

      const reply = await client.callTool({ name: 'region', arguments: { name: 'East' } });
      assert.equal(reply.isError, true);
      assert.equal(reply.content[0].text, cases.legacyInputError);
      assert.equal(reads, 0);
    } else {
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
    assert.ok((await client.listResources()).resources.some(r => r.name === 'menu'));
    assert.equal((await client.readResource({ uri: 'menu://special' })).contents[0].text, 'coffee');
    assert.equal((await client.callTool({ name: 'special', arguments: {} })).content[0].text, 'coffee');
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
      const delivered = Promise.withResolvers();
      client.setNotificationHandler('notifications/resources/updated', event => delivered.resolve(event.params.uri));
      const stream = await client.listen(cases.subscriptions);
      assert.deepEqual(stream.honoredFilter, cases.subscriptions);
      bus.publish({ kind: 'resource_updated', uri: 'menu://tomorrow' });
      bus.publish({ kind: 'resource_updated', uri: 'menu://today' });
      const timeout = setTimeout(() => delivered.reject(new Error('No resource notification')), 5000);
      try {
        assert.equal(await delivered.promise, 'menu://today');
      } finally {
        clearTimeout(timeout);
      }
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
const minimal = createMcpServer({
  ...cases.serverInfo,
  tools: { listing: lookup(z.string(), 'tea') },
  subscriptions: bus,
});
const observer = new Client({ name: 'observer', version: '1' }, { versionNegotiation: { mode: { pin: version } } });
try {
  await observer.connect(
    new StreamableHTTPClientTransport(url, { fetch: (url, init) => minimal.handle(new Request(url, init)) }),
  );
  const stream = await observer.listen(cases.subscriptions);
  assert.deepEqual(stream.honoredFilter, { toolsListChanged: true });
  await stream.close();
} finally {
  await observer.close();
}
requests = 0;
async function probe(options, capabilities = {}, progress = false) {
  const app = createMcpServer({ ...cases.serverInfo, tools: { region: lookup(z.string(), 'East') }, ...options });
  const body = structuredClone(cases.request.body);
  body.params.arguments = {};
  body.params._meta['io.modelcontextprotocol/clientCapabilities'] = capabilities;
  if (progress) body.params._meta.progressToken = 1;
  return app.handle(new Request(url, { method: 'POST', headers: cases.request.headers, body: JSON.stringify(body) }));
}
// Echo state only to the issuing server or a replica with the same key.
{
  const seen = [];
  function create(requestStateKey, configure, name = cases.serverInfo.name) {
    return createMcpServer({
      ...cases.serverInfo,
      name,
      requestStateKey,
      configure,
      tools: { region: lookup(z.string(), 'East') },
      toolOptions: {
        region: {
          requestInput(req) {
            const state = req.requestState();
            seen.push(state);
            if (state === undefined) return { resultType: 'input_required', requestState: 'step-1' };
          },
        },
      },
    });
  }

  async function exchange(server, requestState, args = {}) {
    const body = structuredClone(cases.request.body);
    body.params.arguments = args;
    if (requestState !== undefined) body.params.requestState = requestState;
    const response = await server.handle(
      new Request(url, { method: 'POST', headers: cases.request.headers, body: JSON.stringify(body) }),
    );
    return response.json();
  }

  for (const configure of [undefined, () => {}]) {
    const first = create(undefined, configure);
    const { requestState } = (await exchange(first)).result;
    assert.ok(requestState && requestState !== 'step-1');
    assert.equal((await exchange(first, requestState)).result.structuredContent, 'East');
    assert.equal((await exchange(first, requestState + 'x')).error.code, -32602);
    assert.equal((await exchange(first, requestState, { other: true })).error.code, -32602);
    assert.equal((await exchange(create(), requestState)).error.code, -32602);
    assert.deepEqual(seen.splice(0), [undefined, 'step-1']);
  }
  const key = crypto.getRandomValues(new Uint8Array(32));
  const { requestState } = (await exchange(create(key))).result;
  const replica = create(key, () => {});
  assert.equal((await exchange(replica, requestState)).result.structuredContent, 'East');
  const other = create(key, undefined, 'other');
  assert.equal((await exchange(other, requestState)).error.code, -32602);
  assert.throws(() => create('short'), RangeError);
  assert.deepEqual(seen, [undefined, 'step-1']);
}
for (const [caps, input] of cases.inputs) {
  const options = {
    toolOptions: {
      region: { requestInput: () => ({ resultType: 'input_required', inputRequests: { choice: input } }) },
    },
  };
  const missing = await (await probe(options)).json();
  assert.equal(missing.error.code, -32021);
  const reply = await (await probe(options, caps)).json();
  assert.deepEqual(reply.result.inputRequests.choice, input);
}
for (const streaming of [undefined, false, true]) {
  const options = {
    streaming,
    toolOptions: {
      region: {
        async requestInput(req) {
          if (req._meta?.progressToken)
            await req.notify({ method: 'notifications/progress', params: { progressToken: 1, progress: 1 } });
        },
      },
    },
  };
  const plain = await probe(options);
  assert.match(plain.headers.get('content-type'), /application\/json/);
  assert.equal((await plain.json()).result.structuredContent, 'East');
  const response = await probe(options, {}, true);
  if (streaming) {
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const frames = (await response.text())
      .split('\n')
      .filter(line => line.startsWith('data:'))
      .map(line => JSON.parse(line.slice(5)));
    assert.equal(frames[0].method, 'notifications/progress');
    assert.equal(frames.at(-1).result.structuredContent, 'East');
  } else {
    assert.equal((await response.json()).result.structuredContent, 'East');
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
// Registration must not initiate a legacy exchange, even when the client offers roots.
for (const supportsRoots of [false, true]) {
  const server = app.register(new McpServer(cases.serverInfo));
  const client = new Client(
    { name: 'local', version: '1' },
    { versionNegotiation: { mode: 'legacy' }, capabilities: supportsRoots ? { roots: {} } : {} },
  );
  let asked = false;
  if (supportsRoots) {
    client.setRequestHandler('roots/list', () => {
      asked = true;
      return { roots: [] };
    });
  }
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const before = reads;
  try {
    await server.connect(remote);
    await client.connect(local);
    const reply = await client.callTool({ name: 'region', arguments: { name: 'East' } });
    assert.equal(reply.isError, true);
    assert.equal(reply.content[0].text, cases.legacyInputError);
    assert.equal(asked, false);
    assert.equal(reads, before);
  } finally {
    await client.close();
    await server.close();
  }
}

// A modern host receives the same input request as handle().
{
  const host = createMcpHandler(() => app.register(new McpServer(cases.serverInfo)));
  const response = await host.fetch(
    new Request(url, {
      method: 'POST',
      headers: { ...cases.request.headers, 'Mcp-Param-Region': 'East' },
      body: JSON.stringify(cases.request.body),
    }),
  );
  const { result } = await response.json();
  assert.equal(result.resultType, 'input_required');
  assert.equal(result.inputRequests.location.method, 'roots/list');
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

// An aborted partial upload must reject immediately without waiting for the host to close the body stream.
for (const abortBefore of [true, false]) {
  const controller = new AbortController();
  let canceled = false;
  let started;
  const reading = new Promise(resolve => {
    started = resolve;
  });
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('{"question":'));
    },
    pull() {
      started();
    },
    cancel() {
      canceled = true;
      return new Promise(() => {});
    },
  });
  if (abortBefore) controller.abort();
  const pending = guarded.handle(
    new Request('https://demo.test/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      duplex: 'half',
      body,
    }),
    { storage: { load: unexpected, save: unexpected } },
  );
  if (!abortBefore) {
    await reading;
    controller.abort();
  }
  let timer;
  await assert.rejects(
    Promise.race([
      pending,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Aborted upload stayed pending')), 500);
      }),
    ]).finally(() => clearTimeout(timer)),
    { name: 'AbortError' },
  );
  if (!abortBefore) assert.equal(canceled, true);
  assert.deepEqual(effects, []);
}

// Rejection of an oversized body must not wait for host cleanup either.
{
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(new Uint8Array(65537));
    },
    cancel: () => new Promise(() => {}),
  });
  const request = new Request('https://demo.test/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    duplex: 'half',
    body,
  });
  assert.equal((await guarded.handle(request)).status, 413);
  assert.deepEqual(effects, []);
}
