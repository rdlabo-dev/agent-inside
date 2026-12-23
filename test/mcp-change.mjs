import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@agent-inside/mcp';
import { bookingTools as tools } from './booking.ts';

const rows = new Map();
const storage = {
  withLock: (_, work) => work(),
  load: id => rows.get(id),
  save: (id, data) => rows.set(id, data),
};
let mode,
  id,
  calls = 0,
  revision = 1,
  writes = 0;
const context = {
  canChange: true,
  current: () => ({ guests: 2, version: revision }),
  change(guests, expected, key) {
    assert.equal(guests, 4);
    assert.equal(expected, String(revision));
    writes++;
    assert.equal(key, displayedId);
    if (mode === 'lost') throw new Error('secret');
    return { status: 'completed', text: 'Done' };
  },
};
const otherRows = new Map();
const other = { ...context };
let caller = context;
function scopedStorage(host) {
  if (host === other) return { ...storage, load: id => otherRows.get(id), save: (id, data) => otherRows.set(id, data) };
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
  logger: { debug: record, info: record, warn: record, error: record },
  ...options,
  name: 'venue',
  async approve(offer) {
    assert.equal(offer.finishReason, 'pending');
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
  for (mode of ['decline', 'cancel', 'changed', 'revoked', 'approve', 'lost']) {
    context.canChange = true;
    if (mode === 'cancel') {
      await assert.rejects(call(), e => e.data?.status === 499);
      const restored = await tools.update.restore(id, { context, storage, version: '1' });
      assert.equal(restored.finishReason, 'pending');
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
    assert.equal(logs.filter(e => e.event === 'execute').length, Number(mode === 'approve' || mode === 'lost'));
    const last = logs.at(-1);
    assert.equal(last.actionStatus, { approve: 'completed', decline: 'declined' }[mode]);
    if (mode === 'changed') assert.equal(last.finishReason, 'pending');
    if (mode === 'lost') assert.ok(last.failed);
    assert.ok(!JSON.stringify(logs).includes(displayedId));
    assert.ok(!JSON.stringify(logs).includes('secret'));
    assert.ok(!JSON.stringify(result).includes(displayedId));
    if (mode === 'approve' || mode === 'decline')
      assert.equal(result.structuredContent.status, mode === 'approve' ? 'completed' : 'declined');
    else {
      assert.ok(result.isError);
      assert.match(result.content[0].text, /Do not retry/);
      assert.equal(result.content[0].text.includes('Review the updated terms'), mode === 'changed');
    }
    assert.ok(!JSON.stringify(result).includes('secret'));
    assert.equal(writes, mode === 'lost' ? 2 : mode === 'approve' ? 1 : 0);
    if (mode === 'lost' || mode === 'changed') {
      assert.equal(
        (await tools.update.restore(id, { context, storage, version: '2' })).finishReason,
        'thread_conflict',
      );
      const restored = await tools.update.restore(id, { context, storage, version: '1' });
      if (mode === 'changed') {
        assert.equal(restored.finishReason, 'pending');
        assert.notEqual(restored.actionId, displayedId);
        const stale = await tools.update({ approve: displayedId, context, storage, version: '1' });
        assert.equal(stale.finishReason, 'thread_conflict');
        revision++;
        const next = await tools.update({ approve: restored.actionId, context, storage, version: '1' });
        assert.equal(next.finishReason, 'pending');
        assert.notEqual(next.actionId, restored.actionId);
        assert.equal((await tools.update.restore(id, { context, storage, version: '1' })).actionId, next.actionId);
        const declined = await tools.update({ reject: next.actionId, context, storage, version: '1' });
        assert.equal(declined.actionStatus, 'declined');
        assert.equal(writes, 0);
      } else {
        assert.equal(restored.finishReason, 'outcome_unknown');
        assert.equal(restored.actionStatus, undefined);
      }
    }
  }
  assert.equal(writes, 2);
  caller = other;
  mode = 'decline';
  assert.equal((await call()).structuredContent.status, 'declined');
  assert.ok(otherRows.has(id) && !rows.has(id));
  assert.equal((await tools.update.restore(id, { context, storage, version: '1' })).finishReason, 'thread_conflict');
  caller = context;
  mode = 'immediate';
  context.approval = { revision: String(revision), actionId: displayedId };
  const before = calls;
  app = createMcpServer({ ...options, name: 'venue', preview: false });
  assert.equal((await call()).structuredContent.status, 'completed');
  assert.equal(calls, before);
  assert.equal(writes, 3);
} finally {
  await client.close();
}
