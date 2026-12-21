import { policy } from '../wasm.js';

// Some gateways serialize USD as a decimal string. Never coerce missing
// values, booleans or empty strings to a free request.
export function reportedCost(value: unknown): number | undefined {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  return validRate(value) ? value : undefined;
}

export function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function validRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0;
}

// Keep a lower bound internally, but only publish complete totals.
export function completeTokens(known: number, incomplete: boolean) {
  const total = policy().complete_tokens(known, incomplete);
  return Number.isNaN(total) ? null : total;
}
