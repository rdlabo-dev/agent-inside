import { z } from 'zod';
import { memoryStorage, tool, VersionConflictError } from '@agent-inside/core';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@agent-inside/mcp';
import { bookingTools as tools } from './booking.ts';

const storage = memoryStorage();
let mode,
  id,
  calls = 0,
  revision = 1,
  available = false,
  writes = 0;
const context = {
  canChange: true,
  current() {
    if (!available) throw new Error('Private booking hold');
    return { guests: 2, version: revision };
  },
  change(guests, expected, key) {
    assert.equal(guests, 4);
    assert.equal(expected, String(revision));
    if (!available || mode === 'stale') throw new VersionConflictError('secret');
    writes++;
    assert.equal(key, mode === 'immediate' ? 'app-approval' : displayedId);
    if (mode === 'lost') throw new Error('secret');
    return { status: 'completed', text: 'Done' };
  },
};
const otherStorage = memoryStorage();
const other = { ...context };
let caller = context;
function scopedStorage(host) {
  if (host === other) return otherStorage;
  assert.equal(host, context);
  return storage;
}
const options = { tools, storage: scopedStorage, version: '1' };
assert.throws(() => createMcpServer({ ...options, name: 'venue', storage }), /storage factory/);
let abort, displayedId;
const logs = [];
async function record(entry) {
  logs.push(entry);
  throw Error('sink unavailable');
}
let app = createMcpServer({
  toolOptions: {
    update: {
      content() {
        throw new Error('renderer failed');
      },
    },
  },
  logger: { debug: record, info: record, warn: record, error: record },
  ...options,
  name: 'venue',
  approve(offer) {
    assert.equal(offer.status, 'pending');
    assert.equal(offer.toolId, 'booking.update');
    assert.ok(offer.summary && offer.expiresAt);
    assert.ok(!('interrupt' in offer || 'preview' in offer || 'revision' in offer));
    calls++;
    assert.equal(offer.changes.guests.after, 4);
    id = offer.threadId;
    displayedId = offer.actionId;
    assert.ok(displayedId);
    if (mode === 'cancel') abort.abort();
    if (mode === 'changed') revision++;
    if (mode === 'revoked') context.canChange = false;
    return mode !== 'decline';
  },
});
const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
const url = new URL('https://demo.test/mcp');
function call(args) {
  return client.callTool({ name: 'update', arguments: { guests: 4, ...args } });
}
try {
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      fetch(url, init) {
        abort = new AbortController();
        return app.handle(new Request(url, { ...init, signal: abort.signal }), { context: caller });
      },
    }),
  );
  const update = (await client.listTools()).tools.find(t => t.name === 'update');
  assert.equal(update.annotations.readOnlyHint, false);
  assert.ok((await call({ approved: true })).isError);
  assert.ok((await call({ approve: 'fake' })).isError);
  assert.ok((await call({ preview: false })).isError);
  assert.equal(calls, 0);
  logs.length = 0;
  const unavailable = await call();
  assert.ok(logs.some(e => e.event === 'preview' && e.failed));
  assert.ok(unavailable.isError);
  available = true;
  assert.ok(!JSON.stringify([unavailable, logs]).includes('Private booking hold'));
  assert.equal(calls, 0);
  assert.equal(writes, 0);
  for (mode of ['decline', 'cancel', 'changed', 'revoked', 'stale', 'approve', 'lost']) {
    context.canChange = true;
    if (mode === 'cancel') {
      await assert.rejects(call(), e => e.data?.status === 499);
      const restored = await tools.update.restore(id, { context, storage, version: '1' });
      assert.equal(restored.status, 'pending');
      assert.equal(writes, 0);
      continue;
    }
    logs.length = 0;
    const before = calls;
    const result = await call();
    assert.equal(calls, before + 1);
    assert.deepEqual(
      logs.filter(e => e.event === 'turn').map(e => e.operation),
      ['propose', mode === 'decline' ? 'reject' : 'approve'],
    );
    assert.equal(logs.filter(e => e.event === 'execute').length, Number(['approve', 'stale', 'lost'].includes(mode)));
    const last = logs.at(-1);
    const status = { approve: 'completed', decline: 'declined', stale: 'not_executed' }[mode];
    assert.equal(last.actionStatus, status);
    if (mode === 'changed') assert.equal(last.finishReason, 'pending');
    if (mode === 'lost') assert.ok(last.failed);
    assert.ok(!JSON.stringify(logs).includes(displayedId));
    assert.ok(!JSON.stringify(logs).includes('secret'));
    assert.ok(!JSON.stringify(result).includes(displayedId));
    if (mode === 'approve') assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    if (status) assert.equal(result.structuredContent.status, status);
    else {
      assert.ok(result.isError);
      assert.match(result.content[0].text, /Do not retry/);
      assert.equal(result.content[0].text.includes('Review the updated terms'), mode === 'changed');
    }
    assert.ok(!JSON.stringify(result).includes('secret'));
    assert.ok(!JSON.stringify(result).includes('usage'));
    assert.equal(writes, mode === 'lost' ? 2 : mode === 'approve' ? 1 : 0);
    if (mode === 'lost' || mode === 'changed') {
      await assert.rejects(tools.update.restore(id, { context, storage, version: '2' }), Error);
      const restored = await tools.update.restore(id, { context, storage, version: '1' });
      if (mode === 'changed') {
        assert.equal(restored.status, 'pending');
        assert.notEqual(restored.actionId, displayedId);
        const access = { context, storage, version: '1' };
        await assert.rejects(tools.update({ actionId: displayedId, action: 'approve', ...access }), Error);
        revision++;
        const next = await tools.update({ actionId: restored.actionId, action: 'approve', ...access });
        assert.equal(next.status, 'pending');
        assert.notEqual(next.actionId, restored.actionId);
        assert.equal((await tools.update.restore(id, access)).actionId, next.actionId);
        const declined = await tools.update({ actionId: next.actionId, action: 'reject', ...access });
        assert.equal(declined.status, 'rejected');
        assert.equal(writes, 0);
      } else {
        assert.equal(restored.status, 'outcome_unknown');
        assert.equal(restored.actionId, displayedId);
      }
    }
  }
  assert.equal(writes, 2);
  caller = other;
  mode = 'decline';
  assert.equal((await call()).structuredContent.status, 'declined');
  assert.ok(await otherStorage.load(id));
  assert.equal(await storage.load(id), undefined);
  await assert.rejects(tools.update.restore(id, { context, storage, version: '1' }), Error);
  caller = context;
  mode = 'immediate';
  context.approval = { revision: String(revision), actionId: 'app-approval' };
  const before = calls;
  app = createMcpServer({ ...options, name: 'venue', preview: false });
  available = false;
  assert.equal((await call()).structuredContent.status, 'not_executed');
  assert.equal(writes, 2);
  available = true;
  assert.equal((await call()).structuredContent.status, 'completed');
  assert.equal(calls, before);
  assert.equal(writes, 3);

  const attempts = [];
  const reserve = tool({
    id: 'booking.reserve',
    description: 'Reserve seats',
    enabled: true,
    inputSchema: z.object({}),
    outputSchema: z.string(),
    preview: () => assert.fail('Unexpected preview'),
    execute(_, write) {
      assert.ok(!('revision' in write));
      attempts.push(write.actionId);
      throw new Error('Lost reply for ' + write.actionId);
    },
  });
  const keys = [];
  const tracked = {
    load: storage.load,
    save(key, thread, added) {
      keys.push(key);
      return storage.save(key, thread, added);
    },
  };
  app = createMcpServer({ name: 'venue', version: '1', tools: { reserve }, storage: () => tracked, preview: false });
  const failed = await client.callTool({ name: 'reserve', arguments: {} });
  assert.ok(failed.isError);
  assert.equal(keys.length, 1);
  const restored = await reserve.restore(keys[0], { storage: tracked, version: '1' });
  assert.equal(restored.status, 'outcome_unknown');
  assert.ok(restored.actionId);
  assert.deepEqual(attempts, [restored.actionId]);
  assert.ok(!JSON.stringify(failed).includes(restored.actionId));
} finally {
  await client.close();
}
