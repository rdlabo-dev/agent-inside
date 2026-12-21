import type { ConversationResult } from '../types/runtime.js';
import { snapshot, type Conversation } from '../context/conversation.js';
import { errorMessage, type AgentErrorCode } from '../types/errors.js';
import type { Checkpoint, Memory } from '../context/compaction.js';
import type { decisions } from './decisions.js';
import { InvalidUsage } from '../usage/accounting.js';
import type { TurnAccounting } from '../types/result.js';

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

export function failedTurn(
  failure: TurnAccounting & { errorCode: AgentErrorCode; maxStepsReached?: boolean },
  state?: Conversation,
): ConversationResult {
  return { ...failure, state: state ?? snapshot({ messages: [] }), reply: errorMessage(failure.errorCode) };
}

type Driver = ReturnType<typeof decisions>;

function turnOptions({ progress, ledger, maxSteps }: Driver, signal?: AbortSignal) {
  const { observation } = ledger;
  return {
    runtime: progress.runtime,
    maxSteps,
    signal,
    control: observation.control,
    onRejected: observation.rejected,
    aborted: () => ({ errorCode: 'cancelled' }) as const,
    exhausted: () => ({ errorCode: progress.stopped ?? 'exhausted' }) as const,
    unavailable: () => ({ errorCode: progress.stopped ?? 'unavailable' }) as const,
  };
}
export type TurnControl = ReturnType<typeof turnOptions>;
export type TurnStop = ReturnType<TurnControl['aborted' | 'exhausted' | 'unavailable']>;

// Both transports cross the same budget gates before compaction and classification.
// A failed turn has no history to commit. Keep all metered work even on exceptions.
export async function runProviderTurn<T extends { message: string }>(
  driver: Driver,
  signal: AbortSignal | undefined,
  memory: Memory | undefined,
  summarize: Parameters<Driver['checkpoint']>[2],
  run: (control: TurnControl, checkpoint: Checkpoint | undefined) => Promise<T | TurnStop>,
): Promise<
  TurnAccounting &
    (
      | { errorCode: AgentErrorCode; maxStepsReached?: boolean; reply?: never }
      | { reply: T; checkpoint?: Checkpoint; errorCode?: never }
    )
> {
  const { ledger, maxSteps, progress } = driver;
  const { observation } = ledger;
  const control = turnOptions(driver, signal);
  let checkpoint = memory?.checkpoint;
  let result: T | TurnStop;
  try {
    if (!maxSteps || signal?.aborted || !ledger.canStart()) result = control.exhausted();
    else {
      checkpoint = await driver.checkpoint(memory, signal, summarize);
      result = signal?.aborted || !ledger.canStart() ? control.exhausted() : await run(control, checkpoint);
    }
  } catch (cause) {
    if (!(cause instanceof InvalidUsage)) throw new TurnError(cause, ledger.total(), observation.trace());
    result = { errorCode: 'unavailable' };
  }
  const accounting = { usage: ledger.total(), trace: observation.trace() };
  if (signal?.aborted) return { ...accounting, errorCode: 'cancelled' as const };
  if (observation.budgetStopped) return { ...accounting, errorCode: 'budget_exceeded' as const };
  if ('errorCode' in result)
    return {
      ...accounting,
      errorCode: result.errorCode,
      maxStepsReached: result.errorCode === 'exhausted' && (!maxSteps || progress.core.remaining() === 0),
    };
  return { ...accounting, reply: result, checkpoint };
}
