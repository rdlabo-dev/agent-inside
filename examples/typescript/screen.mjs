import { createAgent } from '@agent-inside/core';

import { tools } from './support/staff-tools.mjs';

// Build this handler for an authenticated request. The host supplies current grants.
export function inventoryScreen(provider) {
  return createAgent({
    model: provider,
    tools: { stock: tools.stock },
  });
}

// Only pass complete pairs from the current user's authorized screen.
export function publicHistory(rows) {
  return rows.flatMap((row, i) => {
    const question = rows[i - 1];
    return row.speaker === 'assistant' && question?.speaker === 'user' && row.context
      ? [[question.text, row.context]]
      : [];
  });
}
