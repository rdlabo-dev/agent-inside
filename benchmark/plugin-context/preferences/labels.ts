import type { AgentPlugin } from '@agent-inside/core';

export function orderStatusLabel(displayQuestion: string, labels: ReadonlyMap<string, string>): AgentPlugin {
  return {
    id: 'order-status-label',
    hooks: {
      beforeGenerate({ question, getReads }) {
        if (question !== displayQuestion) return;
        const [order, extra] = getReads();
        if (extra || order?.tool.name !== 'orderStatus') return;
        const { result } = order;
        if (!result || typeof result !== 'object' || !('status' in result)) return;
        const label = typeof result.status === 'string' && labels.get(result.status);
        if (label) return { notes: [{ readIndex: 0, text: `画面の表示名「${label}」` }] };
      },
    },
  };
}
