import { tool } from '@agent-inside/core';
import { z } from 'zod';

export const calls: (number | string)[] = [];
export const tables = tool({
  description: 'Find available times and total price tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.object({ times: z.array(z.string()), totalJPY: z.int().describe('Total including tax') }),
  execute({ guests }) {
    calls.push(guests);
    return {
      times: guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
      totalJPY: 5000 * guests,
      privateNote: 'private',
    };
  },
});
export let bookingCalls = 0;
export const booking = tool({
  description: 'My private booking',
  enabled: (ctx: { allowed: boolean }) => ctx.allowed,
  inputSchema: z.object({}),
  outputSchema: z.array(z.string()),
  execute() {
    bookingCalls++;
    return ['19:00'];
  },
});
