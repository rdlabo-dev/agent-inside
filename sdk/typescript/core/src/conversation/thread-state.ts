import { policy } from '../wasm.js';
import type { Conversation } from '../context/conversation.js';
import type { Pending } from '../types/approval.js';
export interface Write {
  name: string;
  key: string;
  version: string;
  state: 'claimed' | 'completed';
}
export type Receipt =
  | ({ interruptId: string; state: 'claimed' } & Pick<Pending, 'name' | 'version'>)
  | { interruptId: string; state: 'completed' | 'declined' | 'expired' | 'invalidated' | 'not_executed' };
export interface ThreadState extends Conversation {
  write?: Write;
  interrupt?: (Pending & { state: 'pending' }) | Receipt;
}

export function pendingApproval(receipt: ThreadState['interrupt']): receipt is Pending & { state: 'pending' } {
  return receipt?.state === 'pending';
}

export function blocksNewRun({ interrupt }: ThreadState) {
  const now = Date.now();
  return (
    pendingApproval(interrupt) &&
    (typeof interrupt.expiresAt !== 'number' || !policy(interrupt.state).can_expire(interrupt.expiresAt, now))
  );
}
