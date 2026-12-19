import type { AgentInput } from './input.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ModelSchema } from '../schema.js';
import type { ExecutionConfig, InterruptDecision } from './approval.js';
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
type Args<C, O> = object extends C ? [options?: O] : [options: O];
type Mode = ExecutionConfig | undefined;
type Ledger<E> = E extends { checkpoints: true }
  ? { budget?: import('../agent/request.js').BudgetOptions }
  : E extends { interrupts: true }
    ? {
        budget?:
          import('../agent/request.js').BudgetOptions | { approval: import('../usage/policy.js').ApprovalBudget };
      }
    : unknown;
type Id = string | null;
type RunMethods<C, O, E extends Mode, I extends Id> = true extends (
  E extends { readonly checkpoints?: infer Enabled } ? Enabled : false
)
  ? TextRunner<C, O, I>
  : StructuredRunner<Omit<O, 'output'>, I> & TextRunner<C, O, I>;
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
  ) => Promise<RunResult<StandardSchemaV1.InferOutput<S>, I>>;
  /**
   * Start a turn and follow progress while waiting for the validated output or a stop reason.
   * @param message - User input or an HTTP request containing the message.
   * @param options - Context and turn settings, including the schema for the final answer.
   * @since 0.1.0
   */
  runStreamed: <S extends ModelSchema, T extends O & { output: S } = O & { output: S }>(
    message: AgentInput | Request,
    options: RunSettings<T, O & { output: S }> & { output: S },
  ) => StreamedRun<StandardSchemaV1.InferOutput<S>, I>;
}
interface TextRunner<C, O, I extends Id> {
  /**
   * Run one turn and inspect finishReason before displaying the reply or requesting approval.
   * @param message - User input or an HTTP request containing the message.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  run: <T extends O = O>(
    message: AgentInput | Request,
    ...args: Args<C, RunSettings<T, O>>
  ) => Promise<RunResult<never, I>>;
  /**
   * Start a turn immediately and return controls for progress, corrections and cancellation.
   * @param message - User input or an HTTP request containing the message.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  runStreamed: <T extends O = O>(
    message: AgentInput | Request,
    ...args: Args<C, RunSettings<T, O>>
  ) => StreamedRun<never, I>;
}
type Resume<C, O> = {
  /**
   * With interrupts enabled, submit the user's decision for a pending action.
   * @param input - The pending interrupt ID and the user’s approval or refusal.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.1.0
   */
  resume: <T extends O = O>(
    input: InterruptDecision,
    ...args: Args<C, RunSettings<T, O>>
  ) => Promise<RunResult<never, string>>;
};
type DiscardOptions<O> = Pick<O, keyof O & ('context' | 'signal' | 'budget')>;
type ThreadMethods<C, O, E extends Mode> = { readonly id: string } & (E extends { interrupts: true }
  ? Resume<C, O>
  : E extends { interrupts: boolean }
    ? Partial<Resume<C, O>>
    : unknown) &
  (E extends { checkpoints: true }
    ? {
        /**
         * With checkpoints enabled, continue a run by ID or check the outcome of a claimed write.
         * @param runId - The run ID saved with the checkpoint.
         * @param args - Turn options. Supply context when required by your tools.
         * @since 0.1.0
         */
        recover: <T extends O = O>(
          runId: string,
          ...args: Args<C, RunSettings<T, O>>
        ) => Promise<RunResult<never, string>>;
        /**
         * With checkpoints enabled, discard a read or pending approval checkpoint. Returns false if removal is unsafe.
         * @param runId - The run ID saved with the checkpoint.
         * @param args - Owner context and budget for the stored run.
         * @since 0.1.0
         */
        discard<T extends DiscardOptions<O> = DiscardOptions<O>>(
          runId: string,
          ...args: Args<C, T & ExactKeys<T, DiscardOptions<O>>>
        ): Promise<boolean>;
      }
    : unknown);

/**
 * A conversation handle that keeps the same ID and owner scope across turns.
 * @interface
 * @example
 * ```ts
 * // With interrupts enabled, submit the decision for the displayed preview.
 * await thread.resume({ interruptId, approved }, options);
 * // With checkpoints enabled, recover after a lost response or discard a safe checkpoint.
 * await thread.recover(runId, options);
 * await thread.discard(runId, options);
 * ```
 */
export type Thread<C extends object = object, E extends Mode = undefined> = RunMethods<
  C,
  ThreadRunOptions<C> & Ledger<E>,
  E,
  string
> &
  ThreadMethods<C, ThreadRunOptions<C> & Ledger<E>, E>;
type Http<C, O> = {
  /**
   * Handle a POST request and return JSON or a stream of server-sent events based on the Accept header.
   * @param request - A POST with a JSON message. Request text/event-stream for progress events.
   * @param args - Turn options. Supply context when required by your tools.
   * @since 0.3.0
   */
  handle<T extends O = O>(request: Request, ...args: Args<C, RunSettings<T, O>>): Promise<Response>;
};
type SingleTurn<C extends object> = RunMethods<C, RunOptions<C>, undefined, null>;
type Scoped = { scope: readonly [string, ...string[]] };
type Conversations<C extends object, E extends Mode, Owner extends ThreadOptions> = {
  /**
   * Start a conversation or reopen one by ID. Stored conversations require a trusted scope.
   * @param options - Optional ID and owner scope.
   */
  thread: Owner extends Scoped
    ? <T extends Owner = Owner>(options: T & ExactKeys<T, Owner>) => Thread<C, E>
    : <T extends Owner = Owner>(options?: T & ExactKeys<T, Owner>) => Thread<C, E>;
};
/**
 * Run individual turns, handle HTTP requests or continue a conversation through a thread.
 * @interface
 */
export type Agent<C extends object = object> = SingleTurn<C> &
  Http<C, HttpOptions<C>> &
  Conversations<C, undefined, ThreadOptions>;
/**
 * A resumable operation must be bound to an owner on its first request.
 * @interface
 */
export type ScopedAgent<C extends object, E extends Mode = ExecutionConfig> = (E extends undefined
  ? RunMethods<C & Scoped, RunOptions<C> & Scoped, undefined, null>
  : unknown) &
  Http<C & Scoped, HttpOptions<C> & Scoped & Ledger<E> & (E extends undefined ? unknown : { threadId?: string })> &
  Conversations<C, E, ThreadOptions & Scoped>;
