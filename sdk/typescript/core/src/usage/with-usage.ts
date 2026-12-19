import { InvalidUsage, type usageLedger } from './accounting.js';
import type { TurnAccounting } from '../types/result.js';

type Ledger = ReturnType<typeof usageLedger>;
/** Keep observed work attached to a failed turn. */
export class TurnError extends Error implements TurnAccounting {
  constructor(
    cause: unknown,
    readonly usage: TurnAccounting['usage'],
    readonly trace: TurnAccounting['trace'],
  ) {
    super('Assistant turn failed', { cause });
    this.name = 'TurnError';
  }
}

// Preserve billable work when a provider fails after making a request.
export async function withUsage<T>(ledger: Ledger, work: () => Promise<T>, unavailable: () => T): Promise<T> {
  try {
    return await work();
  } catch (cause) {
    if (cause instanceof InvalidUsage) return unavailable();
    throw new TurnError(cause, ledger.total(), ledger.observation.trace());
  }
}
