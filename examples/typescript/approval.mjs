// One signed-in guest, one booking, no network. The model is scripted.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rmdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { tool, createAgent } from '@agent-inside/core';

import { createAgentClient } from '@agent-inside/core/client';
import { agentError, readAgentRequest } from '@agent-inside/core/server';
import { createMcpServer } from '@agent-inside/mcp';
import { fileThreads } from './file-threads.mjs';
import { connect, localAuth, principal } from './support/local-auth.mjs';
import { offlineProvider } from './support/local-provider.mjs';

// Only the scripted demo simulates a click. Real apps wait for the guest.
if (process.argv.length > 2 && (process.argv.length !== 3 || process.argv[2] !== '--decline'))
  throw new Error('Usage: node approval.mjs [--decline]');
const approved = process.argv.length === 2;

function total(guests) {
  return 3500 + 4000 * guests;
}
const inputSchema = z.strictObject({ guests: z.int().min(1).max(6) });
const update = tool({
  enabled: ctx => ctx.canChange,
  description: 'Change the party size of the selected booking',
  inputSchema,
  preview({ guests }, { context }) {
    const current = context.current();
    return {
      revision: String(current.version),
      summary: 'Change booking A for December 24?',
      changes: {
        guests: { before: current.guests, after: guests },
        totalJPY: { before: total(current.guests), after: total(guests) },
      },
    };
  },
  execute({ guests }, { context, expectedVersion, idempotencyKey }) {
    assert.ok(expectedVersion && idempotencyKey);
    return context.change(guests, expectedVersion, idempotencyKey);
  },
});
const tools = {
  quote: tool({
    description: 'Estimate the booking total',
    enabled: ctx => ctx.canView,
    inputSchema,
    execute: ({ guests }) => ({ totalJPY: total(guests) }),
  }),
  update,
};

const directory = await mkdtemp(join(tmpdir(), 'approval-'));
const database = join(directory, 'booking.db');
const db = new DatabaseSync(database);
// Each row is both a version of this booking and its receipt.
db.exec(`CREATE TABLE booking (version INTEGER PRIMARY KEY, guests INTEGER, receipt TEXT UNIQUE);
         INSERT INTO booking VALUES (1, 2, NULL)`);
function current() {
  return db.prepare('SELECT version, guests FROM booking ORDER BY version DESC LIMIT 1').get();
}
function change(guests, expectedVersion, key) {
  const result = db
    .prepare(
      `INSERT INTO booking
    SELECT version + 1, ?, ? FROM booking
    WHERE version = ? AND version = (SELECT MAX(version) FROM booking)
    ON CONFLICT(receipt) DO NOTHING`,
    )
    .run(guests, key, expectedVersion);
  if (!result.changes && !db.prepare('SELECT 1 FROM booking WHERE receipt = ? AND guests = ?').get(key, guests))
    return { status: 'version_conflict' };
  return { guests };
}

// Fixed venue, booking and membership revision for this single guest.
const context = { current, change, canChange: true, canView: true };
const Scope = { View: 'booking.view', Change: 'booking.change' };
const auth = localAuth(async ({ tenantId, userId, scopeId }) => {
  if (tenantId !== principal.tenantId || userId !== principal.userId || scopeId !== null) return null;
  return {
    context: ({ scopes }) => ({
      ...context,
      canChange: context.canChange && scopes.includes(Scope.Change),
      canView: context.canView && scopes.includes(Scope.View),
    }),
    scopes: [Scope.View, Scope.Change],
    canIssueTokens: true,
    accessVersion: '1',
  };
});

// The external assistant only gets a quote, even though the guest can edit in the app.
async function quote() {
  const mcp = createMcpServer({ name: 'restaurant', version: '1', tools, auth });
  const client = await connect(mcp, auth, [Scope.View]);
  try {
    const { tools: visible } = await client.listTools();
    assert.equal(visible.length, 1);
    const [quote] = visible;
    assert.equal(quote.annotations.readOnlyHint, true);
    const args = { guests: 4 };
    const result = await client.callTool({ name: quote.name, arguments: args });
    assert.equal(result.structuredContent.totalJPY, 19500);
    await assert.rejects(client.callTool({ name: 'update', arguments: args }), { code: -32602 });
    assert.equal(current().version, 1);
    console.log(
      `Quote for four: ¥${result.structuredContent.totalJPY.toLocaleString('en-US')}. Booking still for two.`,
    );
  } finally {
    await client.close();
  }
}

async function openAgent() {
  const conversations = await fileThreads(directory);
  // Reject concurrent attempts in this private, single-writer demo.
  conversations.withLock = async (_, work) => {
    const lock = join(directory, 'busy');
    await mkdir(lock);
    try {
      return await work();
    } finally {
      await rmdir(lock);
    }
  };
  const { model, decide } = offlineProvider('update', () => ({
    type: 'tool-call',
    toolCallId: crypto.randomUUID(),
    toolName: 'update',
    input: '{"guests":3}',
  }));
  return createAgent({ model, decide, tools, storage: conversations, version: 'booking-v1' });
}

async function requestChange() {
  const agent = await openAgent();
  let selected = false;
  const client = createAgentClient({
    endpoint: 'https://example.test/booking',
    replySchema: z.strictObject({ message: z.string() }),
    async fetch(url, init) {
      const request = new Request(url, init);
      const input = await readAgentRequest(request).catch(() => undefined);
      if (!input || Object.keys(input.body).length) return agentError('invalid_request');
      const { message } = input;
      if (!selected)
        return Response.json(
          { data: { message: 'Select a booking first.' }, meta: { threadId: null, usage: { totalTokens: 0 } } },
          { headers: { 'cache-control': 'no-store' } },
        );
      return (await agent.thread().run(message, { context })).toResponse();
    },
  });
  const early = await client.send('Change it to three.');
  assert.equal(early.meta.usage.totalTokens, 0);
  assert.equal(early.data.message, 'Select a booking first.');
  selected = true;
  const result = await client.send('Change booking A to three.');
  assert.equal(result.finishReason, 'interrupted');
  assert.deepEqual(result.interrupt.changes, {
    guests: { before: 2, after: 3 },
    totalJPY: { before: 11500, after: 15500 },
  });
  assert.equal(current().version, 1);
  const { guests, totalJPY } = result.interrupt.changes;
  console.log(
    `Awaiting approval: ${guests.before} → ${guests.after} guests, ¥${totalJPY.before.toLocaleString('en-US')} → ¥${totalJPY.after.toLocaleString('en-US')}.`,
  );
  return result;
}

try {
  await quote();
  const { meta, interrupt } = await requestChange();
  // Simulate a decision and replay it after a lost response.
  for (let attempt = 0; attempt < 2; attempt++) {
    db.close();
    db.open();
    const agent = await openAgent();
    const thread = agent.thread({ id: meta.threadId });
    const result = await thread.resume({ interruptId: interrupt.interruptId, approved }, { context });
    assert.equal(result.finishReason, 'completed');
    assert.equal(result.actionStatus, approved ? 'completed' : 'declined');
    assert.equal(result.usage.totalTokens, 0);
    assert.equal(current().version, approved ? 2 : 1);
    assert.equal(current().guests, approved ? 3 : 2);
  }
  assert.equal(db.prepare('SELECT COUNT(receipt) AS saved FROM booking').get().saved, approved ? 1 : 0);
  console.log(approved ? 'Approval retried. One change saved for three guests.' : 'Declined. Booking still for two.');
} finally {
  if (db.isOpen) db.close();
  await rm(directory, { recursive: true, force: true });
}
