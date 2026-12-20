import type { Interrupt } from './wire.js';

/** The user's approval or refusal for the exact interrupt shown to them. */
export interface InterruptDecision {
  readonly interruptId: string;
  readonly approved: boolean;
}

/** Configure versioned action approvals and optional recovery checkpoints on a locked thread store. */
export type ExecutionConfig = {
  /** Persist intermediate results for recovery. Automatic for versioned read-only catalogs. */
  readonly checkpoints?: true;
  /** Change on incompatible handler or schema updates. */
  readonly version: string;
  readonly ttlMs?: number;
};

export interface Pending extends Interrupt {
  name: string;
  version: string;
  previewJson: string;
  input: string;
  args: string;
}
