import type { Interrupt } from './wire.js';

/** The user's approval or refusal for the exact interrupt shown to them. */
export interface InterruptDecision {
  readonly interruptId: string;
  readonly approved: boolean;
}

export interface Pending extends Interrupt {
  name: string;
  version: string;
  previewJson: string;
  input: string;
  args: string;
}
