import { tool, type ToolContext } from '@agent-inside/core'
import { z } from 'zod'
import { tables } from './tools.ts'

type Booking = {
  canChange: boolean
  current(): { version: number; guests: number }
  change(guests: number, revision: string, key: string): { guests: number } | { status: 'version_conflict' }
  receipt(key: string): { status: 'completed'; text: string } | 'unknown' | 'not_executed'
}

const update = tool({
  description: 'Change the number of guests on the selected booking',
  enabled: (booking: Booking) => booking.canChange,
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  async previewInChat({ guests }, { context: booking }: ToolContext<Booking>) {
    const before = booking.current()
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
    }
  },
  outputSchema: z.object({ guests: z.int() }),
  execute({ guests }, { context, expectedVersion, idempotencyKey }) {
    return context.change(guests, expectedVersion, idempotencyKey)
  },
  reply: ({ guests }) => 'Booking updated for ' + guests,
  reconcile: ({ context, idempotencyKey }) => context.receipt(idempotencyKey),
})

const booking = tool({
  description: 'Read the current guest count and total price of my booking',
  enabled: (context: Booking) => context.canChange,
  inputSchema: z.strictObject({}),
  outputSchema: z.object({ guests: z.int(), totalJPY: z.int() }),
  async execute(_, { context }: ToolContext<Booking>) {
    const { guests } = context.current()
    return { guests, totalJPY: (await tables({ guests: guests })).totalJPY }
  },
})

export const bookingTools = { tables, booking, update }
