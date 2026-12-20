import { policy } from '../wasm.js';
import writePolicy from '../tools/write-policy.js';
import type { Conversation } from '../context/conversation.js';
import type { Pending } from '../types/approval.js';
import type { Fact } from '../tools/reads.js';

export interface AttachmentRef {
  id: string;
  digest: string;
  expiresAt: number;
}

export interface ExecutionCheckpoint {
  attachment?: AttachmentRef;
  runId: string;
  version: string;
  message: string;
  expiresAt: number;
  totalTokens: number;
  facts: Fact[];
  replayFrom?: number;
  write?: { name: string; key: string; state: 'claimed' | 'completed' };
}

export type Receipt =
  | ({ interruptId: string; state: 'claimed' } & Pick<Pending, 'name' | 'version'>)
  | { interruptId: string; state: 'completed' | 'declined' | 'expired' | 'invalidated' };
export interface ThreadState extends Conversation {
  access?: string;
  execution?: ExecutionCheckpoint;
  interrupt?: (Pending & { state: 'pending' }) | Receipt;
}

export function recovery(state: keyof typeof writePolicy.recover | undefined) {
  return typeof state === 'string' && Object.hasOwn(writePolicy.recover, state)
    ? writePolicy.recover[state]
    : 'conflict';
}

export function pendingApproval(receipt: ThreadState['interrupt']): receipt is Pending & { state: 'pending' } {
  return recovery(receipt?.state) === 'approve';
}

export function needsReconciliation(state: ThreadState) {
  return recovery(state.interrupt?.state) === 'reconcile' || recovery(state.execution?.write?.state) === 'reconcile';
}

export function blocksNewRun(state?: ThreadState) {
  if (!state) return false;
  if (needsReconciliation(state)) return true;
  const { execution, interrupt } = state;
  const now = Date.now();
  if (execution && (!Number.isSafeInteger(execution.expiresAt) || execution.expiresAt > now)) return true;
  return (
    pendingApproval(interrupt) &&
    (typeof interrupt.expiresAt !== 'number' || !policy(interrupt.state).can_expire(interrupt.expiresAt, now))
  );
}
