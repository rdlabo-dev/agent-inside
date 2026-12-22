import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@agent-inside/mcp';
import { createAgent } from '@agent-inside/core';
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
  writes = 0,
  savedKey;
const context = {
  canChange: true,
  current: () => ({ guests: 2, version: revision }),
  change(guests, expected, key) {
    assert.equal(guests, 4);
    assert.equal(expected, String(revision));
    writes++;
    assert.equal(key, displayedId);
    savedKey = key;
    if (mode === 'lost') throw new Error('secret');
    return { status: 'completed', text: 'Done' };
  },
  receipt(key) {
    assert.equal(key, savedKey);
    return { status: 'completed', text: 'Done' };
  },
};
const options = { tools, storage, version: '1' };
let abort, displayedId;
const logs = [];
async function record(entry) {
  logs.push(entry);
  throw Error('sink unavailable');
}
const app = createMcpServer({
  logger: { debug: record, info: record, warn: record, error: record },
  ...options,
  name: 'venue',
  async approve(offer) {
    assert.deepEqual(offer.interrupt.changes, offer.changes);
    assert.equal(offer.interrupt.summary, offer.summary);
    assert.ok(!('revision' in offer.interrupt));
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
        return app.handle(new Request(url, { ...init, signal: abort.signal }), { context });
      },
    }),
  );
  const update = (await client.listTools()).tools.find(t => t.name === 'update');
  assert.equal(update.annotations.readOnlyHint, false);
  assert.ok((await call({ approved: true })).isError);
  assert.equal(calls, 0);
  for (mode of ['decline', 'cancel', 'changed', 'revoked', 'approve', 'lost']) {
    context.canChange = true;
    if (mode === 'cancel') {
      await assert.rejects(call(), e => e.data?.status === 499);
      const restored = await createAgent({ ...options, model: {} })
        .thread({ id })
        .restore({ context });
      assert.equal(restored.finishReason, 'interrupted');
      assert.equal(writes, 0);
      continue;
    }
    logs.length = 0;
    const before = calls;
    const result = await call();
    assert.equal(calls, before + 1);
    assert.deepEqual(
      logs.filter(e => e.event === 'turn').map(e => e.operation),
      ['propose', 'resume'],
    );
    assert.equal(logs.filter(e => e.event === 'execute').length, Number(mode === 'approve' || mode === 'lost'));
    const last = logs.at(-1);
    assert.equal(last.actionStatus, { approve: 'completed', decline: 'declined' }[mode]);
    if (mode === 'changed') assert.equal(last.finishReason, 'interrupted');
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
      const wrong = createAgent({ ...options, version: '2' }).thread({ id });
      assert.equal((await wrong.restore({ context })).finishReason, 'thread_conflict');
      const reopened = createAgent(options).thread({ id });
      const restored = await reopened.restore({ context });
      if (mode === 'changed') {
        assert.equal(restored.finishReason, 'interrupted');
        assert.notEqual(restored.actionId, displayedId);
        const stale = await reopened.resume({ actionId: displayedId, approved: true }, { context });
        assert.equal(stale.finishReason, 'thread_conflict');
        revision++;
        const next = await reopened.resume({ actionId: restored.actionId, approved: true }, { context });
        assert.equal(next.finishReason, 'interrupted');
        assert.notEqual(next.actionId, restored.actionId);
        assert.equal((await reopened.restore({ context })).actionId, next.actionId);
        const declined = await reopened.resume({ actionId: next.actionId, approved: false }, { context });
        assert.equal(declined.actionStatus, 'declined');
        assert.equal(writes, 0);
      } else {
        assert.equal(restored.actionStatus, 'completed');
        assert.equal(restored.actionId, displayedId);
      }
    }
  }
  assert.equal(writes, 2);
} finally {
  await client.close();
}
