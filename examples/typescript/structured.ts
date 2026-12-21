import { z } from 'zod';
import { createAgent, tool } from '@agent-inside/core';
import { defineProvider, type DecisionProvider, type StructuredTransport } from '@agent-inside/core/provider';

export function stockAssistant(
  models: Record<'routine' | 'reasoning' | 'advanced', string>,
  decide: DecisionProvider,
  transport: StructuredTransport,
  readStock: (sku: string) => Promise<number>,
) {
  const lookup = tool({
    description: 'Look up stock by SKU and report the exact count.',
    inputSchema: z.strictObject({ sku: z.string() }),
    outputSchema: z.object({ sku: z.string(), count: z.number().int() }),
    execute: async ({ sku }) => ({ sku, count: await readStock(sku) }),
  });

  const model = defineProvider({ models, generate: transport });
  return createAgent({ model, decide, tools: { lookup } });
}
