// For the A–D experiment packages. Main only accepts context, notes and activeTools.
import type { AgentPlugin } from '@agent-inside/core';
import { packingRequest, packingText } from './rules.ts';

export function packingAnswer(box: number | null): AgentPlugin {
  return {
    id: 'packing-answer',
    hooks: {
      beforeGenerate({ question, getReads }) {
        const target = packingRequest(question, box);
        if (!target) return;
        const [read, extra] = getReads();
        if (extra || read?.tool.name !== 'stock' || read.args.sku !== target.sku) return;
        const answer = packingText(read.result, target.size);
        if (answer) return { answer };
      },
    },
  };
}
