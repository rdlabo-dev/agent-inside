import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { mcpSession } from './mcp.js';
import { pythonMcpRuntime } from './python-node.js';

const createPython = await pythonMcpRuntime();

function openTypeScript(t) {
  const call = t.mock.method(Client.prototype, 'callTool');
  t.after(() => {
    assert.equal(call.mock.callCount(), 1);
    assert.deepEqual(call.mock.calls[0].arguments[0], { name: 'updateBooking', arguments: { guests: 4 } });
  });
  return mcpSession();
}

function openPython() {
  const session = createPython();

  return {
    async start() {
      return JSON.parse(await session.start());
    },
    async decide(id, approved) {
      return JSON.parse(await session.decide(id, approved));
    },
    close() {
      return session.close();
    },
    destroy() {
      assert.equal(session.calls, 1);
      session.destroy();
    },
  };
}

test('Python MCP lists the read and the booking action without executing either', async t => {
  const session = createPython();
  t.after(() => session.destroy());
  const definitions = JSON.parse(await session.definitions());
  assert.deepEqual(
    definitions.map(tool => [tool.name, tool.annotations.readOnlyHint]),
    [
      ['tables', true],
      ['update_booking', false],
    ],
  );
  assert.equal(session.calls, 0);
});

for (const [name, create] of [
  ['updateBooking', openTypeScript],
  ['update_booking', openPython],
]) {
  describe(name, () => {
    function open(t) {
      const fetch = t.mock.method(globalThis, 'fetch', () => {
        throw Error('Unexpected network request');
      });
      const session = create(t);
      t.after(async () => {
        await session.close();
        session.destroy?.();
        assert.equal(fetch.mock.callCount(), 0);
      });
      return session;
    }

    function checkOffer(offer, total) {
      assert.equal(offer.name, name);
      assert.equal(offer.tool, 'booking.update');
      assert.deepEqual(offer.args, { guests: 4 });
      assert.equal(offer.status, 'pending');
      assert.equal(offer.calls, 1);
      assert.ok(offer.actionId);
      assert.deepEqual(offer.changes, { guests: { before: 2, after: 4 }, total: { before: 100, after: total } });
      assert.deepEqual(offer.saved, { guests: 2, total: 100 });
      assert.equal(offer.writes, 0);
    }

    test('one MCP call returns a tool error, and only a fresh host approval updates the booking', async t => {
      const session = open(t);
      const first = await session.start();
      checkOffer(first, 200);
      assert.equal(first.response, undefined);
      await assert.rejects(session.start());
      await assert.rejects(session.decide(first.actionId, 'yes'));
      const changing = session.decide(first.actionId, true);
      await assert.rejects(session.decide(first.actionId, true));
      const next = await changing;
      checkOffer(next, 220);
      assert.notEqual(next.actionId, first.actionId);
      assert.equal(next.response.isError, true);
      assert.match(next.response.content[0].text, /Do not retry/);
      for (const offer of [first, next]) assert.ok(!JSON.stringify(next.response).includes(offer.actionId));
      await assert.rejects(session.decide(first.actionId, true));
      const done = await session.decide(next.actionId, true);
      assert.equal(done.status, 'executed');
      assert.equal(done.calls, 1);
      assert.deepEqual(done.saved, { guests: 4, total: 220 });
      assert.equal(done.writes, 1);
      assert.deepEqual(done.response, next.response);
      await assert.rejects(session.decide(next.actionId, true));
      checkOffer(first, 200);
    });

    test('declining the first offer returns a normal MCP result', async t => {
      const session = open(t);
      const first = await session.start();
      const done = await session.decide(first.actionId, false);
      assert.equal(done.response.structuredContent.status, 'declined');
      assert.equal(done.calls, 1);
      assert.equal(done.status, 'rejected');
      assert.equal(done.writes, 0);
      assert.deepEqual(done.saved, { guests: 2, total: 100 });
    });

    test('declining the new offer leaves the booking and original MCP result unchanged', async t => {
      const session = open(t);
      const first = await session.start();
      const next = await session.decide(first.actionId, true);
      const done = await session.decide(next.actionId, false);
      assert.equal(done.calls, 1);
      assert.equal(done.status, 'rejected');
      assert.deepEqual(done.response, next.response);
      assert.equal(done.writes, 0);
      assert.deepEqual(done.saved, { guests: 2, total: 100 });
    });

    test('closing the demo cancels the pending MCP call and invalidates the offer', async t => {
      const session = open(t);
      const first = await session.start();
      await session.close();
      await assert.rejects(session.decide(first.actionId, true));
    });
  });
}
