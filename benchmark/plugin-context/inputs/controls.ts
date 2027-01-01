import { AgentError, tool, type AgentPlugin } from '@agent-inside/core';
import { z } from 'zod';
import { ConfirmQuantity } from './apps.ts';
import { stock, quantity, type Order } from './stock.ts';

export const suggestion = '数量が文字列なら照会せず、利用者に数量を確認してください。';

export function adviseOnly(hide: boolean): AgentPlugin {
  return {
    id: 'ask-quantity',
    hooks: {
      beforeGenerate() {
        return hide ? { activeTools: [], context: suggestion } : { context: suggestion };
      },
    },
  };
}

export async function askOnLimit(run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof AgentError && error.reason === 'max_steps') throw new ConfirmQuantity();
    throw error;
  }
}

export const hideRetry: AgentPlugin = {
  id: 'hide-retry',
  hooks: {
    beforeGenerate({ step, getReads }) {
      if (step > 0 && !getReads().length) return { activeTools: [] };
    },
  },
};

export function preprocess(selected: Order) {
  const field = z.preprocess(value => (value === String(selected.quantity) ? selected.quantity : value), quantity);
  const inputSchema = stock.inputSchema.extend({ quantity: field });
  return tool({
    id: 'stock.preprocessed',
    description: stock.description,
    enabled: stock.enabled,
    inputSchema,
    outputSchema: stock.outputSchema,
    execute(input, options) {
      if (input.sku !== selected.sku || input.unit !== selected.unit || input.quantity !== selected.quantity)
        throw new Error('Outside this selection');
      return stock(input, options);
    },
  });
}
