import type { Usage } from './types.js';
import { loadTurn } from '#turn';

export function usage(left: unknown, right: unknown) {
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  return loadTurn().usage(left, right);
}

export function record(totals: Usage, report?: Pick<Usage, 'inputTokens' | 'outputTokens'>) {
  totals.requests++;
  totals.inputTokens = usage(totals.inputTokens, report?.inputTokens);
  totals.outputTokens = usage(totals.outputTokens, report?.outputTokens);
  const tokens = usage(report?.inputTokens, report?.outputTokens);
  totals.totalTokens = usage(totals.totalTokens, tokens);
  return tokens;
}
