import type { ExecutionConfig } from '../conversation/thread-store.js';
import type { AgentInput } from './input.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ModelSchema } from '../schema.js';
import type { InterruptDecision } from './approval.js';
import type { StreamEvent } from './events.js';
import type { ExactKeys } from '../utils/options.js';
import type { HttpOptions, RunOptions, ThreadOptions, ThreadRunOptions } from '../agent/request.js';
import type { Projection, RunResult } from './result.js';
/** A streamed progress update or the final run.completed event carrying the result. */
export type RunEvent<T = never, I extends Id = Id> = StreamEvent<RunResult<T, I>>;
/** A running turn with optional progress events, controls and an independently awaitable result. */
export interface StreamedRun<T = never, I extends Id = Id> {
  /**
   * Consume the events as an HTTP stream. For structured output, serialize only fields the client may see.
   * @param args - A serializer that selects the public fields of a structured result.
   * @since 0.3.0
   */
  toResponse<B>(...args: [T] extends [never] ? [] : [Projection<T, B>]): Promise<Response>;
  /**
   * Queue a correction for this turn. Returns false if the run can no longer accept changes.
   * @param message - The user’s correction to the current turn.
   * @since 0.1.0
   */
  steer(message: string): boolean;
  /** Request cancellation of pending work. Completed writes remain in effect. */
  cancel(): boolean;
  /** Iterate once for progress and the final result. Calling toResponse also consumes this stream. */
  events: AsyncIterable<RunEvent<T, I>>;
  /** Wait for the final result even if you skip the event stream. */
  result: Promise<RunResult<T, I>>;
}
type RunSettings<T, O> = T &
  ExactKeys<T, O> &
  (T extends { limits: infer L }
    ? { limits: L & ExactKeys<L, import('../usage/invocation.js').InvocationLimits> }
    : unknown);
type Args<C, O> = [O] extends [{ threadId: string }] ? [options: O] : object extends C ? [options?: O] : [options: O];
type Mode = ExecutionConfig | undefined;
type Id = string | null;
type ResultId<T, I> = I extends string
  ? string
  : T extends { threadId: string }
    ? string
    : 'threadId' extends keyof T
      ? T['threadId'] extends undefined
        ? null
        : Id
      : null;
// Preserve the history alternatives when replacing the output option.
type StructuredOptions<O> = O extends unknown ? Omit<O, 'output'> : never;
type RunMethods<C, O, I extends Id> = StructuredRunner<StructuredOptions<O>, I> & TextRunner<C, O, I>;
interface StructuredRunner<O, I extends Id> {
  /**
   * Run a turn with an output schema. Read output only when finishReason is completed.
   * @param message - User input or an HTTP request containing the message.
   * @param options - Context and turn settings, including the schema for the final answer.
   * @since 0.1.0
   */
  run: <S extends ModelSchema, T extends O & { output: S } = O & { output: S }>(
    message: AgentInput | Request,
    options: RunSettings<T, O & { output: S }> & { output: S },
  ) => Promise<RunResult<StandardSchemaV1.InferOutput<S>, ResultId<T, I>>>;
  /**
   * Start a turn and follow progress while waiting for the validated output or a stop reason.
   * @param message - User input or an HTTP request containing the message.
   * @param options - Context and turn settings, including the schema for the final answer.
   * @since 0.1.0
   */
  runStreamed: <S extends ModelSchema, T extends O & { output: S } = O & { output: S }>(
    message: AgentInput | Request,
    options: RunSettings<T, O & { output: S }> & { output: S },
  ) => StreamedRun<StandardSchemaV1.InferOutput<S>, ResultId<T, I>>;
}
interface TextRunner<C, O, I extends Id> {
  /**
   * Run one turn and inspect finishReason before displaying the reply or requesting approval.
   * @param message - User input or an HTTP request containing the message.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  run: <T extends O = O & ('threadId' extends keyof O ? { threadId?: never } : unknown)>(
    message: AgentInput | Request,
    ...args: Args<C, RunSettings<T, O>>
  ) => Promise<RunResult<never, ResultId<T, I>>>;
  /**
   * Start a turn immediately and return controls for progress, corrections and cancellation.
   * @param message - User input or an HTTP request containing the message.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  runStreamed: <T extends O = O & ('threadId' extends keyof O ? { threadId?: never } : unknown)>(
    message: AgentInput | Request,
    ...args: Args<C, RunSettings<T, O>>
  ) => StreamedRun<never, ResultId<T, I>>;
}
type Resume<C, O, R = Pick<O, keyof O & ('context' | 'signal' | 'threadId' | 'limits' | 'onEvent')>> = {
  /** Inspect a live approval without running a model or tool. A claimed write may only be reconciled. */
  pending(
    ...args: Args<C, PendingOptions<O>>
  ): Promise<import('./wire.js').Interrupt | { status: 'outcome_unknown'; interruptId: string } | undefined>;
  /**
   * With interrupts enabled, submit the user's decision for a pending action.
   * @param input - The pending interrupt ID and the user’s approval or refusal.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  resume: <T extends R = R>(
    input: InterruptDecision,
    ...args: Args<C, RunSettings<T, R>>
  ) => Promise<RunResult<never, string>>;
};
type PendingOptions<O> = Pick<O, keyof O & ('context' | 'signal' | 'threadId')>;
type ThreadMethods<C, O, E extends Mode> = { readonly id: string } & (E extends ExecutionConfig
  ? Resume<C, O>
  : unknown);
/**
 * A conversation handle that keeps the same ID across turns.
 * @interface
 * @example
 * ```ts
 * // With interrupts enabled, submit the decision for the displayed preview.
 * await thread.resume({ interruptId, approved }, options);
 * ```
 */
export type Thread<C extends object = object, E extends Mode = undefined> = RunMethods<C, ThreadRunOptions<C>, string> &
  ThreadMethods<C, ThreadRunOptions<C>, E>;
type Http<C, O> = {
  /**
   * Handle a POST request and return JSON or a stream of server-sent events based on the Accept header.
   * @param request - A message or an explicit decision for a pending action on an existing thread. Request text/event-stream for progress events.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.3.0
   */
  handle<T extends O = O>(request: Request, ...args: Args<C, RunSettings<T, O>>): Promise<Response>;
};
type AgentRuns<C extends object> = RunMethods<C, RunOptions<C>, null>;
type Conversations<C extends object, E extends Mode> = {
  /** Allocate a handle without saving, or reopen an ID authorized by the application. */
  thread<T extends object = ThreadOptions>(options?: T & ThreadOptions & ExactKeys<T, ThreadOptions>): Thread<C, E>;
};
/**
 * Run individual turns, handle HTTP requests or continue a conversation through a thread.
 * @interface
 */
export type Agent<C extends object = object, E extends Mode = undefined> = ([E] extends [undefined]
  ? AgentRuns<C>
  : RunMethods<C, Omit<RunOptions<C>, 'prior'>, E extends undefined ? null : string>) &
  (E extends ExecutionConfig ? Resume<C, ThreadRunOptions<C> & { threadId: string }> : unknown) &
  Http<C, HttpOptions<C> & ([E] extends [undefined] ? unknown : { threadId?: string | undefined })> &
  Conversations<C, E>;
