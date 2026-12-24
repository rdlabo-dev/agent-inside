import { tool } from '@agent-inside/core';
import { z } from 'zod';

const inventory = new Map([
  ['red', 12],
  ['blue', 8],
]);
function canRead({ canReadInventory = false } = {}) {
  return canReadInventory;
}
const inputSchema = z.strictObject({ sku: z.string() });

// Simulated staff session, local data only.
export const context = { canReadInventory: true };

export const tools = {
  stock: tool({
    description: 'Read the current bottle count for a SKU',
    enabled: canRead,
    inputSchema,
    outputSchema: z.object({ sku: z.string(), count: z.int() }),
    execute: ({ sku }) => ({ sku, count: inventory.get(sku) ?? 0 }),
  }),
  shortage: tool({
    description: 'How many more bottles are needed to reach 20?',
    enabled: canRead,
    inputSchema,
    outputSchema: z.object({ sku: z.string(), missing: z.int() }),
    execute: ({ sku }) => ({ sku, missing: Math.max(0, 20 - (inventory.get(sku) ?? 0)) }),
  }),
};
