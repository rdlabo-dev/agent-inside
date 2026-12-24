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
    description: 'Check stock',
    enabled: true,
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
    description: 'Reserve a bottle',
    enabled: true,
    inputSchema: reservation,
    outputSchema: z.object({ available: z.int() }),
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
