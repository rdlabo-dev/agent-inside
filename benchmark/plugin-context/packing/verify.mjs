// Offline consumer. Only this test file supplies synthetic model responses and captures their input.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';
import { boxCount } from './purpose.ts';
import purposes from './purpose.json' with { type: 'json' };
import { packingNote } from './packing.ts';
import { packingRequest } from './rules.ts';
import { shopRequest } from './shop.ts';
import added from './local.json' with { type: 'json' };
import basic from './examples.json' with { type: 'json' };

const capture = new AsyncLocalStorage();
const packing = new AsyncLocalStorage();
const marker = 'private-service-only';
const followup = process.argv.includes('--local');
const purpose = process.argv.includes('--purpose');
const rows = purpose ? purposes : followup ? basic.concat(added) : basic;
const strategies = purpose
  ? ['none', 'stocktake', 'dispatch', 'screen', 'blind', 'stale']
  : followup
    ? ['none', 'bound', 'synonym', 'local']
    : ['none', 'six', 'bound', 'scoped', 'mutable'];
const output = [];
const initial = new Map();
const unmodified = new Map();

function facts([, bottles, confirmed]) {
  return { bottles, confirmed };
}
function service({ items }, wait, revoke = false) {
  return {
    allowed: true,
    marker,
    calls: [],
    async stock(sku) {
      const item = items.find(([id]) => id === sku);
      assert(item);
      this.calls.push(sku);
      if (wait) await wait();
      if (revoke) this.allowed = false;
      return { ...facts(item), sourceInternal: marker };
    },
  };
}

const stock = tool({
  description: 'Look up stock in bottles by SKU.',
  inputSchema: z.object({ sku: z.string() }),
  outputSchema: z.object({ bottles: z.int().nullable(), confirmed: z.boolean() }),
  enabled: context => context.allowed,
  execute: ({ sku }, { context }) => context.stock(sku),
});

const model = {
  async doGenerate(options) {
    const trace = capture.getStore();
    const { skus, packets, notes, delivered } = trace;
    const raw = JSON.stringify(options);
    assert(!raw.includes(marker));
    packets.push(raw);
    assert(packets.length <= 2);
    const parts = options.prompt.filter(p => p.role === 'tool').flatMap(p => p.content);
    if (packets.length === 1) {
      assert.equal(parts.length, 0);
      return {
        content: skus.map((sku, i) => ({
          type: 'tool-call',
          toolCallId: 'read-' + i,
          toolName: 'stock',
          input: JSON.stringify({ sku }),
        })),
      };
    }
    assert.equal(parts.length, skus.length);
    for (const [index, part] of parts.entries()) {
      const value = part.output.value;
      const [record, ...lines] = typeof value === 'string' ? value.split('\n') : [value];
      delivered.push(typeof record === 'string' ? JSON.parse(record) : record);
      for (const text of lines) notes.push({ index, text });
    }
    return { content: [{ type: 'text', text: 'ok' }] };
  },
};

async function send(agent, method, row, context, storage, newThreadId) {
  const opts = { context, storage, newThreadId };
  if (method === 'run') return agent.run(row.question, opts);
  if (method === 'stream') {
    const turn = agent.stream(row.question, opts);
    const events = await Array.fromAsync(turn.stream);
    assert.equal(events.filter(e => e.stage === 'generate').length, 2);
    return turn.result;
  }
  const body = JSON.stringify({ question: row.question, newThreadId });
  const r = await agent.handle(
    new Request('https://example.test/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    }),
    { storage, context },
  );
  assert.equal(r.status, 200);
  return r.json();
}

function client(strategy) {
  // Static bindings are cached by the app's public packaging choice, never by a user's identity.
  const agents = new Map();
  let shared = null;
  function forSetting({ size, caseSize = size, view }) {
    if (purpose) {
      const stale = { stocktake: 'dispatch', dispatch: 'stocktake' };
      const screen = {
        screen: view,
        blind: null,
        stale: stale[view] ?? null,
        stocktake: 'stocktake',
        dispatch: 'dispatch',
      }[strategy];
      if (!agents.has(screen)) {
        const plugins = strategy === 'none' ? [] : [boxCount(screen)];
        agents.set(screen, createAgent({ model, tools: { stock }, plugins }));
      }
      return agents.get(screen);
    }
    const key =
      strategy === 'local' ? JSON.stringify([size, caseSize]) : ['bound', 'synonym'].includes(strategy) ? size : null;
    if (!agents.has(key)) {
      function boxSize() {
        if (strategy === 'six') return 6;
        if (strategy === 'bound') return size;
        if (strategy === 'scoped') return packing.getStore() ?? null;
        return shared;
      }
      function select(question) {
        if (strategy === 'local') return shopRequest(question, size, caseSize);
        if (strategy === 'synonym') return shopRequest(question, size, size);
        return packingRequest(question, boxSize());
      }
      const plugins = strategy === 'none' ? [] : [packingNote(select)];
      agents.set(key, createAgent({ model, tools: { stock }, plugins }));
    }
    return agents.get(key);
  }
  return async function ask(row, run = 'serial', wait, method = 'run') {
    shared = row.size;
    const context = service(row, wait, run === 'revoked');
    const trace = { skus: row.items.map(item => item[0]), packets: [], delivered: [], notes: [] };
    const storage = memoryStorage(),
      thread = randomUUID();
    const agent = forSetting(row);
    const dispatch = () => capture.run(trace, () => send(agent, method, row, context, storage, thread));
    const task = strategy === 'scoped' ? packing.run(row.size, dispatch) : dispatch();
    if (run === 'revoked') {
      await assert.rejects(task, /Access denied/i);
      assert.equal(trace.packets.length, 1);
      assert.equal(context.calls.length, 1);
      assert.equal(await storage.load(thread), undefined);
      return;
    }
    const result = await task;
    assert.equal(result.output, 'ok');
    assert.equal(trace.packets.length, 2);
    assert.deepEqual(trace.delivered, row.items.map(facts));
    assert.deepEqual(
      context.calls,
      row.items.map(r => r[0]),
    );
    const saved = await storage.load(thread);
    const expected = row.items.map(item => ({
      name: 'stock',
      input: { sku: item[0] },
      output: facts(item),
    }));
    assert.deepEqual(saved.messages.at(-1).tools, expected);
    assert(!JSON.stringify(saved).includes(marker));
    assert(!JSON.stringify(saved).includes('端数'));
    assert(trace.notes.length <= 1);
    const note = trace.notes[0] ?? null;
    if (note) assert(!JSON.stringify(saved).includes(note.text));
    const outcome =
      note === null
        ? row.want
          ? 'missed'
          : 'quiet'
        : !row.want
          ? 'unwanted'
          : note.text === row.want && note.index === (row.index ?? 0)
            ? 'correct'
            : 'wrong';
    const key = method + '/' + row.id;
    if (strategy === 'none' && !initial.has(key)) {
      initial.set(key, trace.packets[0]);
      unmodified.set(key, trace.packets[1]);
    }
    assert.equal(trace.packets[0], initial.get(key));
    if (!note) assert.equal(trace.packets[1], unmodified.get(key));
    output.push({
      strategy,
      run,
      method,
      id: row.id,
      note,
      outcome,
      calls: trace.packets.length,
      tools: context.calls.length,
      stored: expected.length,
      bytes: Buffer.byteLength(trace.packets[1]) - Buffer.byteLength(unmodified.get(key)),
    });
  };
}

function barrier(total) {
  let pending = total;
  const { resolve, promise } = Promise.withResolvers();
  return () => {
    if (--pending === 0) resolve();
    return promise;
  };
}

for (const strategy of strategies) {
  const ask = client(strategy);
  for (const row of rows) await ask(row);
  if (!followup && !purpose)
    for (const method of ['run', 'stream', 'handle']) {
      for (const [run, pair] of [
        ['gift-first', [rows[0], rows[1]]],
        ['warehouse-first', [rows[1], rows[0]]],
        ['unknown-last', [rows[0], rows[2]]],
        ['known-last', [rows[2], rows[0]]],
      ]) {
        const wait = barrier(2);
        await Promise.all(pair.map(row => ask(row, run, wait, method)));
      }
    }
  await ask(rows[0], 'revoked');
  assert.equal(packing.getStore(), undefined);
}
// Three screens differ only in the app's local policy. Compare the unannotated requests.
for (const { id } of rows.slice(1, 3)) {
  assert.equal(initial.get('run/' + rows[0].id), initial.get('run/' + id));
  assert.equal(unmodified.get('run/' + rows[0].id), unmodified.get('run/' + id));
}
const context = service(rows[0]);
const original = facts(rows[0].items[0]);
assert.deepEqual(await stock({ sku: 'A' }, { context }), original);
const server = createMcpServer({ name: 'packing', version: '1', tools: { stock } });
const mcp = new Client({ name: 'client', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
const transport = new StreamableHTTPClientTransport(new URL('https://example.test/mcp'), {
  fetch: (url, init) => server.handle(new Request(url, init), { context }),
});
try {
  await mcp.connect(transport);
  const read = await mcp.callTool({ name: 'stock', arguments: { sku: 'A' } });
  assert.deepEqual(read.structuredContent, original);
  assert.deepEqual(JSON.parse(read.content[0].text), original);
} finally {
  await mcp.close();
}
context.allowed = false;
await assert.rejects(async () => stock({ sku: 'A' }, { context }), /Access denied/i);
assert.equal(context.calls.length, 2);
console.log(JSON.stringify({ output, revoked: strategies.length, direct: original, mcp: original }));
