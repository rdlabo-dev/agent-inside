import { tool, type ToolContext } from '@agent-inside/core';
import { z } from 'zod';
import { tables } from './tools.ts';

const receipt = z.object({ status: z.literal('completed'), text: z.string() });
type Booking = {
  canChange: boolean;
  approval?: { revision: string; actionId: string };
  current(): { version: number; guests: number };
  change(guests: number, revision: string, key: string): z.output<typeof receipt> | { status: 'version_conflict' };
  receipt(key: string): z.output<typeof receipt> | 'unknown' | 'not_executed';
};

const update = tool({
  id: 'booking.update',
  description: 'Change the number of guests on the selected booking',
  enabled: (booking: Booking) => booking.canChange,
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  async previewInChat({ guests }, { context: booking }: ToolContext<Booking>) {
    const before = booking.current();
    return {
      revision: String(before.version),
      summary: 'Change tonight’s 19:00 booking?',
      changes: {
        guests: { before: before.guests, after: guests },
        totalJPY: {
          before: (await tables({ guests: before.guests })).totalJPY,
          after: (await tables({ guests: guests })).totalJPY,
        },
      },
    };
  },
  outputSchema: receipt,
  execute({ guests }, { context, revision, actionId }) {
    revision ??= context.approval?.revision;
    actionId ??= context.approval?.actionId;
    if (!revision || !actionId) throw new Error('Missing approval');
    return context.change(guests, revision, actionId);
  },
  reconcile: ({ context, actionId }) => context.receipt(actionId),
});

const booking = tool({
  description: 'Read the current guest count and total price of my booking',
  enabled: (context: Booking) => context.canChange,
  inputSchema: z.strictObject({}),
  outputSchema: z.object({ guests: z.int(), totalJPY: z.int() }),
  async execute(_, { context }: ToolContext<Booking>) {
    const { guests } = context.current();
    return { guests, totalJPY: (await tables({ guests: guests })).totalJPY };
  },
});

export const bookingTools = { tables, booking, update };
