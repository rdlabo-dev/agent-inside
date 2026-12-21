import type { TurnUsage, UsageRecord } from './usage.js';
import type { Interrupt, ResponseMetadata } from './wire.js';
import type { FinishReason, TraceEntry } from './events.js';
import type { AgentErrorCode } from './errors.js';

/** Calls and charges for the whole run, including review and retries. Incomplete totals are null. */
export type Usage = Pick<TurnUsage, 'cost' | 'calls' | 'budgetStopped'> & {
  totalTokens: number | null;
  entries: readonly UsageRecord[];
  /** Null if any call omitted its input count. */
  inputTokens: number | null;
  /** Null if any call omitted its output count. */
  outputTokens: number | null;
};

/** What every completed turn reports back to the app. */
export interface TurnAccounting<U = TurnUsage> {
  /** Ordered trace of routing decisions, tool dispatches and metered calls. */
  trace: readonly TraceEntry[];
  /** Whole-turn usage including classification, review and rejected attempts. */
  usage: U;
}

interface TurnDetails<I> extends TurnAccounting<Usage> {
  /** Run ID for server-side tracing and usage accounting. */
  runId: string;
  text: string;
  threadId: I;
}
type JsonBody<B> = B extends PromiseLike<unknown> | CallableFunction | NewableFunction
  ? never
  : B extends readonly unknown[]
    ? { [K in keyof B]: JsonBody<B[K]> }
    : B extends object
      ? { [K in keyof B]: JsonBody<B[K]> | Extract<B[K], undefined> }
      : B extends string | number | boolean | null
        ? B
        : never;

type PublicResponse = {
  /** Convert the turn result to an HTTP response. */
  toResponse(): Response;
};
export type Projection<T, B> = { serialize: (output: T) => B & JsonBody<B> };
type Completed<T> = [T] extends [never]
  ? PublicResponse
  : {
      output: T;
      /** Project structured output before returning it in an HTTP response. */
      toResponse<B>(options: Projection<T, B>): Response;
    };

/** Show interrupt when present. Only actionStatus of "completed" confirms a write. Use finishReason for the turn itself. */
export type RunResult<T = never, I extends string | null = string | null> = TurnDetails<I> &
  (
    | ({
        finishReason: 'completed';
        interrupt?: never;
        errorCode?: never;
        actionStatus?: ResponseMetadata['actionStatus'];
      } & Completed<T>)
    | (I extends null
        ? never
        : {
            finishReason: 'interrupted';
            threadId: string;
            interrupt: Interrupt;
            actionStatus?: never;
            errorCode?: never;
          } & PublicResponse)
    | ({
        finishReason: Exclude<FinishReason, 'completed' | 'interrupted'>;
        interrupt?: never;
        actionStatus?: never;
        errorCode: AgentErrorCode;
      } & PublicResponse)
  );
