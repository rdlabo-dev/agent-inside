import { tool } from '@agent-inside/core';
import { z } from 'zod';

const inputSchema = z.strictObject({ sku: z.string() });

const redStock = 12;

export const tools = {
  stock: tool({
    enabled: true,
    description: 'Check stock',
    inputSchema,
    outputSchema: z.object({ count: z.int() }),
    execute: ({ sku }) => ({ count: sku === 'red' ? redStock : 0 }),
  }),
  reserve: tool({
    id: 'order.update',
    enabled: true,
    description: 'Reserve a bottle',
    outputSchema: z.object({ available: z.int() }),
    reconcile: () => 'not_executed',
    inputSchema: z.strictObject({ sku: z.literal('red') }),
    previewInChat: ({ sku }) => ({
      revision: '1',
      summary: 'Reserve one ' + sku + ' bottle?',
      changes: { available: { before: redStock, after: redStock - 1 } },
    }),
    execute() {
      throw Error('This walkthrough never writes');
    },
  }),
};
