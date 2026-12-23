import { createInterface } from 'node:readline';
import { tool, type ThreadStorage } from '@agent-inside/core';
import { z } from 'zod';

// One booking and one guest. Restarting the script resets everything.
const context = { canChange: false };
let guests = 2;
let previews = 0;
let writes = 0;
const receipts = new Map<string, string>();
const price = 50;

const updateBooking = tool({
  id: 'booking.update',
  description: 'Change the number of guests on my booking',
  enabled: (guest: typeof context) => guest.canChange,
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  outputSchema: z.string(),
  preview({ guests: next }) {
    previews++;
    return {
      revision: String(writes),
      summary: 'Change tonight’s booking?',
      changes: { guests: { before: guests, after: next }, total: { before: guests * price, after: next * price } },
    };
  },
  execute({ guests: next }, { context, actionId, revision }) {
    if (!context.canChange || !actionId) throw new Error('Approval required');
    const receipt = receipts.get(actionId);
    if (receipt) return receipt;
    if (revision !== String(writes)) return { status: 'version_conflict' };
    guests = next;
    writes++;
    const text = 'Saved for ' + guests;
    receipts.set(actionId, text);
    return text;
  },
});

// Single process, sequential calls only. Keep one snapshot per thread.
const rows = new Map<string, string>();
const storage: ThreadStorage = {
  withLock: async (_, work) => work(),
  load: async id => rows.get(id),
  async save(id, data) {
    rows.set(id, data);
  },
};

try {
  await updateBooking({ guests: 4 }, { context, storage });
  throw new Error('Expected access to be denied');
} catch (error) {
  if (!(error instanceof Error) || error.message !== 'Access denied') throw error;
  console.log('Access denied | previews', previews, '| writes', writes);
}

// Simulate the host granting access. Never take this flag from user input.
context.canChange = true;
let result = await updateBooking({ guests: 4 }, { context, storage });
const terminal = createInterface({ input: process.stdin });
try {
  const answers = terminal[Symbol.asyncIterator]();
  while (result.status === 'pending') {
    console.log('pending |', guests, 'guests | writes', writes);
    const { guests: party, total } = result.changes as Record<string, { before: number; after: number }>;
    console.log(result.summary);
    console.log(`${party.before} guests ($${total.before}) to ${party.after} guests ($${total.after})`);
    console.log('Expires', new Date(result.expiresAt).toISOString());
    for (const warning of result.warnings ?? []) console.log(warning);
    console.log('Type Approve or Reject');
    const { value: choice } = await answers.next();
    if (choice !== 'Approve' && choice !== 'Reject') break;
    result = await updateBooking({
      actionId: result.actionId,
      action: choice === 'Approve' ? 'approve' : 'reject',
      context,
      storage,
    });
  }
} finally {
  terminal.close();
}
console.log(result.status, '|', guests, 'guests | writes', writes);
