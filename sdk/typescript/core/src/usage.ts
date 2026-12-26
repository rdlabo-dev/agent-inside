import type { Usage } from './types.js';
import { loadTurn } from '#turn';

export function usage(left: unknown, right: unknown) {
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  return loadTurn().usage(left, right);
}

export function tokenCounts(inputTokens: unknown, outputTokens: unknown) {
  return { inputTokens, outputTokens, tokens: usage(inputTokens, outputTokens) };
}

export function record(totals: Usage, report?: { inputTokens?: unknown; outputTokens?: unknown; tokens?: unknown }) {
  totals.requests++;
  totals.inputTokens = usage(totals.inputTokens, report?.inputTokens);
  totals.outputTokens = usage(totals.outputTokens, report?.outputTokens);
  const tokens = usage(0, report?.tokens);
  totals.totalTokens = usage(totals.totalTokens, tokens);
  return tokens;
}
