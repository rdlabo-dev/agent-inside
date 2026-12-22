import { tool } from '@agent-inside/core';
import { z } from 'zod';

export const tools = {
  tables: tool({
    enabled: true,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    execute({ guests }) {
      if (guests > 6) return [];
      if (guests > 4) return ['8 pm'];
      return ['7 pm', '8 pm'];
    },
  }),
};

// Create one booking per mock conversation. Live chat and MCP use only tools above.
export function createBooking() {
  let saved = { guests: 2, total: 100 };
  let price = 50;
  let version = 1;
  const receipts = new Map();
  const update = tool({
    id: 'booking.update',
    description: 'Change the number of guests on my booking',
    inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
    outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
    preview({ guests }) {
      return {
        revision: String(version),
        summary: 'Change the number of guests?',
        changes: {
          guests: { before: saved.guests, after: guests },
          total: { before: saved.total, after: guests * price },
        },
      };
    },
    execute({ guests }, { revision, actionId }) {
      if (!actionId || !revision) throw Error('Missing approval');
      if (receipts.has(actionId)) return receipts.get(actionId);
      if (revision !== String(version)) return { status: 'version_conflict' };
      saved = { guests, total: guests * price };
      version++;
      const receipt = {
        status: 'completed',
        text: 'Your booking has been updated to ' + guests + ' guests. The total is $' + saved.total + '.',
      };
      receipts.set(actionId, receipt);
      return receipt;
    },
    reconcile: ({ actionId }) => receipts.get(actionId) ?? 'not_executed',
  });
  return {
    update,
    changePrice() {
      price = 55;
      version++;
    },
    snapshot: () => ({ tool: update.id, saved, writes: receipts.size }),
  };
}
