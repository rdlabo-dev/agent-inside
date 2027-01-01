import { tool } from '@agent-inside/core';
import { z } from 'zod';

export const quantity = z.int().min(1).max(8);
const order = z.strictObject({ sku: z.string().min(1), unit: z.enum(['box', 'item']), quantity });

export type Order = z.infer<typeof order>;

export type Inventory = { allowed: boolean; count(order: Order): number };

export const stock = tool({
  id: 'stock.strict',
  description: 'Count stock for one product and sale unit.',
  enabled: (inventory: Inventory) => inventory.allowed,
  inputSchema: order,
  outputSchema: z.int().nonnegative(),
  execute(order, { context }) {
    return context.count(order);
  },
});
