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
  const questions = new Map();
  for (const row of rows) {
    if (row.speaker !== 'user' || !row.id) continue;
    if (questions.has(row.id)) throw new Error('Ambiguous question');
    questions.set(row.id, [row.text]);
  }
  for (const row of rows) {
    if (row.speaker !== 'assistant' || !row.context) continue;
    const pair = questions.get(row.replyTo);
    if (!pair) continue;
    if (pair.length === 2) throw new Error('Ambiguous reply');
    pair.push(row.context);
  }
  return [...questions.values()].filter(pair => pair.length === 2);
}
