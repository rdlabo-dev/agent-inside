import type { AgentPlugin } from '@agent-inside/core';
import { packingText } from './rules.ts';

export function packingNote(select: (question: string) => { sku: string; size: number } | undefined): AgentPlugin {
  return {
    id: 'packing-note',
    hooks: {
      beforeGenerate({ question, getReads }) {
        const request = select(question);
        if (!request) return;
        const matches = getReads().flatMap(({ tool, args, result }, readIndex) =>
          tool.name === 'stock' && args.sku === request.sku ? [{ readIndex, result }] : [],
        );
        if (!matches[0] || matches.length !== 1) return;
        const { readIndex, result } = matches[0];
        const text = packingText(result, request.size);
        if (text) return { notes: [{ readIndex, text }] };
      },
    },
  };
}
