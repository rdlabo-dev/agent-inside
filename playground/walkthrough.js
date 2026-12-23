import { tool } from '@agent-inside/core';
import { z } from 'zod';

const inputSchema = z.strictObject({ sku: z.string() });

const redStock = 12;

const reservation = z.strictObject({ sku: z.literal('red') });
function remaining() {
  return { available: redStock - 1 };
}

export const tools = {
  stock: tool({
    enabled: true,
    description: 'Check stock',
    inputSchema,
    outputSchema: z.object({ count: z.int() }),
    execute: ({ sku }) => ({ count: sku === 'red' ? redStock : 0 }),
  }),
  estimate: tool({
    description: 'Check remaining stock after reserving one bottle',
    inputSchema: reservation,
    outputSchema: z.object({ available: z.int() }),
    execute: remaining,
  }),
  reserve: tool({
    id: 'order.update',
    enabled: true,
    description: 'Reserve a bottle',
    outputSchema: z.object({ available: z.int() }),
    inputSchema: reservation,
    preview: ({ sku }) => ({
      revision: '1',
      summary: 'Reserve one ' + sku + ' bottle?',
      changes: { available: { before: redStock, after: remaining().available } },
    }),
    execute() {
      throw Error('This walkthrough never writes');
    },
  }),
};
