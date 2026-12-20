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
  const replies = new Map();
  for (const row of rows) {
    if (row.speaker !== 'assistant' || !row.replyTo || !row.context) continue;
    if (replies.has(row.replyTo)) throw new Error('Ambiguous reply');
    replies.set(row.replyTo, row.context);
  }
  return rows.flatMap(row =>
    row.speaker === 'user' && row.id && replies.has(row.id) ? [[row.text, replies.get(row.id)]] : [],
  );
}
