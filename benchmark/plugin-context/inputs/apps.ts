import { tool, type AgentPlugin, type ToolContext } from '@agent-inside/core';
import { z } from 'zod';
import { stock as original, quantity, type Inventory, type Order } from './stock.ts';

export function shop(value: number | string, selected: number) {
  return value === selected || value === String(selected);
}

export function counter(value: number | string, selected: number) {
  return value === selected;
}

export type Session = Inventory & { selected?: Order; accepts: typeof shop };

export class ConfirmQuantity extends Error {}

export const stock = tool({
  id: 'stock.request',
  description: original.description,
  enabled: original.enabled,
  inputSchema: original.inputSchema.extend({ quantity: quantity.or(z.string().regex(/^[1-8]$/)) }),
  outputSchema: z.strictObject({ quantity, count: original.outputSchema }),
  async execute({ sku, unit, quantity: value }, { context, signal }: ToolContext<Session>) {
    const selected = context.selected;
    if (!selected || selected.sku !== sku || selected.unit !== unit || !context.accepts(value, selected.quantity))
      throw new ConfirmQuantity();
    const quantity = Number(value);
    const count = await original({ sku, unit, quantity }, { context, signal });
    return { quantity, count };
  },
});

export async function requestStock(context: Session, run: (proof: AgentPlugin) => Promise<unknown>) {
  const ask = { kind: 'ask', question: '商品・単位・数量を確認してください。' } as const;
  if (!context.selected) return ask;
  let receipt: unknown;
  try {
    await run({
      id: 'check-stock',
      hooks: {
        beforeGenerate({ getReads }) {
          receipt = getReads().find(read => read.tool.name === 'stock')?.result;
        },
      },
    });
  } catch (error) {
    if (error instanceof ConfirmQuantity) return ask;
    throw error;
  }
  if (!context.allowed) return { kind: 'locked' } as const;
  return receipt === undefined ? ask : ({ kind: 'answer', stock: receipt } as const);
}
