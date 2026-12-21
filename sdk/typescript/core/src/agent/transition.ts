import { blocksNewRun, pendingApproval, type ThreadState } from '../conversation/thread-state.js';
import type { StateStore } from '../conversation/thread-store.js';
import type { Observation } from '../conversation/observation.js';
import type { InterruptDecision } from '../types/approval.js';
import type { ExecutionServices } from './interrupt.js';
import type { AuthorizedThread } from './authorization.js';
import { finishTurn } from './turn.js';
import type { RunResult } from '../types/result.js';

export type RunCommand =
  ReturnType<typeof import('../utils/input.js').start> | { kind: 'resume'; decision: InterruptDecision };

export async function prepareTurn(
  id: string | null,
  command: RunCommand,
  session: AuthorizedThread,
  store: StateStore,
  execution: ExecutionServices | undefined,
  observation: Observation,
): Promise<{ message: string; state?: ThreadState } | RunResult> {
  if (id === null) {
    if (command.kind !== 'start' || execution) throw new TypeError('Durable execution requires a thread');
    return { message: command.input };
  }
  const { key, signal } = session;
  let { state } = session;
  if (command.kind === 'resume') {
    if (!execution || !state) return finishTurn(id, undefined, { errorCode: 'invalid_request' });
    return execution.resume(id, session, state, command.decision, observation);
  }
  if (state?.write && execution) return execution.reconcile(id, session, state, state.write, observation);
  if (state && (state.write || state.interrupt?.state === 'claimed' || blocksNewRun(state)))
    return finishTurn(id, undefined, { errorCode: 'thread_conflict' });
  const status = state?.interrupt?.state;
  if (execution && (status === 'completed' || status === 'declined')) observation.previousApproval = status;
  if (state && pendingApproval(state.interrupt)) {
    state = { ...state, interrupt: { state: 'expired', interruptId: state.interrupt.interruptId } };
    await store.save(key, state);
    observation.notify({ type: 'interrupt.resolved', resolution: 'expired', runId: observation.runId });
    signal?.throwIfAborted();
  }
  return { message: command.input, state };
}
