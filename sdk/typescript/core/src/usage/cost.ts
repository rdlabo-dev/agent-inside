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

// Price lookups may be shared across turns. Cancel only this caller's wait.
export function optionalPrice<T>(
  load: () => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T | undefined> {
  if (timeoutMs <= 0 || signal?.aborted) return Promise.resolve(undefined);
  return new Promise(resolve => {
    function finish(value?: T) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(value);
    }
    const stop = () => finish();
    const timer = setTimeout(stop, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    Promise.resolve().then(load).then(finish, stop);
  });
}

// The usage ledger keeps a lower bound. Only complete totals may leave the turn.
// An exception can leave just the meter records, without a returned call list.
export function usageSummary<T extends number | null>({
  totalTokens: knownTokens,
  calls,
  entries,
  cost,
}: {
  totalTokens: T;
  calls?: readonly { usageStatus?: string }[];
  entries?: readonly { unit: string; status: string }[];
  cost?: number | null;
}) {
  const incomplete = calls
    ? calls.some(call => call.usageStatus === 'unknown')
    : entries?.some(entry => entry.unit === 'token' && entry.status === 'unknown');
  const total = policy().complete_tokens(knownTokens ?? NaN, !!incomplete);
  return { knownTokens, totalTokens: Number.isNaN(total) ? null : total, cost: cost ?? null };
}
