import type { AgentPlugin } from '@agent-inside/core';
import { boxCount } from '../packing/purpose.ts';
import { packingNote } from '../packing/packing.ts';
import { shopRequest } from '../packing/shop.ts';

export function decide(question: string, bottles: number, confirmed: boolean, units: number | null) {
  return note(
    packingNote(text => shopRequest(text, 6, units)),
    question,
    bottles,
    confirmed,
  );
}

export function compare(question: string, bottles: number, confirmed: boolean) {
  return (['stocktake', 'dispatch', null] as const).map(screen => note(boxCount(screen), question, bottles, confirmed));
}

// This isolated test of the app's hook uses one fixture and no Agent or provider.
function note(plugin: AgentPlugin, question: string, bottles: number, confirmed: boolean) {
  const result = plugin.hooks.beforeGenerate?.({
    question,
    step: 1,
    tools: [],
    answerOnly: true,
    getReads: () => [
      {
        tool: { name: 'stock', description: 'Stock in bottles', inputSchema: {} },
        args: { sku: 'A' },
        result: { bottles, confirmed },
      },
    ],
  });
  return result?.notes?.[0]?.text ?? null;
}
