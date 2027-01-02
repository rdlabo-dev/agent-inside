import type { StandardSchemaV1, StandardJSONSchemaV1 } from '@standard-schema/spec';
import type { LanguageModelV4, JSONValue } from '@ai-sdk/provider';
import type { JSONSchema7 } from 'json-schema';
import type { handlers } from './handlers.js';

export type Schema<I = unknown> = StandardSchemaV1<I, unknown> & {
  readonly '~standard': { readonly jsonSchema?: StandardJSONSchemaV1.Converter };
};

export type ObjectSchema = Schema<object>;

export type Input<S extends Schema> = StandardSchemaV1.InferInput<S>;

export type Output<S extends Schema> = StandardSchemaV1.InferOutput<S>;

type Maybe<T> = T | Promise<T>;

/** Trusted per-call application state passed to tool callbacks. */
export type ToolContext<C> = { context: C; signal?: AbortSignal };

export type RunAccess<C, Options> = object extends C
  ? [Options] extends [Store | { preview: false } | { output: ObjectSchema }]
    ? [options: Options & { context?: C }]
    : [options?: Options & { context?: C }]
  : [options: Options & { context: C }];

/** Direct reads accept storage for convenience without accessing it. */
export type Access<C, Controls = { signal?: AbortSignal; logger?: Logger; storage?: ThreadStorage }> = RunAccess<
  C,
  Controls
>;

/** A lookup shared by chat and MCP. Set enabled explicitly to allow MCP access. */
export type Read<C> = {
  readonly id?: string;
  readonly description: string;
  readonly enabled?: boolean | ((context: C) => boolean);
  readonly inputSchema: ObjectSchema;
  readonly outputSchema: Schema;
  /** @internal Core and MCP recheck access before invoking a read. */
  readonly [handlers]: {
    allowed: (context: C) => boolean;
    invoke: (input: unknown, context: C, name?: string, logger?: Logger, signal?: AbortSignal) => Promise<unknown>;
  };
};

type Terms<Changes = Record<string, unknown>> = {
  revision: string;
  summary: string;
  changes: Changes;
  warnings?: string[];
};

type Contract = { version?: string; logger?: Logger };

type DirectAction<I extends ObjectSchema, O extends Schema, C, Changes> = {
  (
    input: Input<I>,
    ...options: Access<C, Cancellation & { logger?: Logger; preview: false; storage?: ThreadStorage }>
  ): Promise<Output<O>>;
  (
    input: Input<I>,
    ...options: Access<C, Cancellation & Store & Contract & ApprovalTiming & { preview?: true }>
  ): Promise<Result<string, Changes> & { usage: Usage }>;
  (
    ...options: RunAccess<C, DecisionInput & Cancellation & Store & Contract>
  ): Promise<Result<string, Changes> & { usage: Usage }>;
  restore(threadId: string, ...options: RunAccess<C, Store & Contract>): Promise<(Result & { usage: Usage }) | null>;
};

type Write<C> = ToolContext<C> & ({ actionId: string; revision: string } | { actionId?: string; revision?: never });

type Definition<I extends ObjectSchema, O extends Schema, C> = {
  id?: string;
  description: string;
  enabled?: boolean | ((context: C) => boolean);
  inputSchema: I;
  outputSchema: O;
};

export type Reader<I extends ObjectSchema, O extends Schema, C> = Definition<I, O, C> & {
  preview?: never;
  execute: (input: Output<I>, options: ToolContext<C>) => Maybe<Input<O>>;
};

export type Writer<I extends ObjectSchema, O extends Schema, C, Changes = Record<string, unknown>> = Definition<
  I,
  O,
  C
> & {
  id: string;
  preview: (args: Output<I>, options: ToolContext<C>) => Maybe<Terms<Changes>>;
  execute: (input: Output<I>, options: Write<C>) => Maybe<Input<O>>;
};

/** A change that requests approval by default. */
export type Action<
  C,
  I extends ObjectSchema = ObjectSchema,
  O extends Schema = never,
  Changes = Record<string, unknown>,
> = ([O] extends [never]
  ? unknown
  : DirectAction<I, O, C, Changes extends Record<string, JSONValue> ? Changes : unknown>) &
  Readonly<Definition<I, Schema, C>> & {
    readonly id: string;
    /** @internal Only the runtime can prepare an action. */
    readonly [handlers]: {
      allowed: (context: C) => boolean;
      /** @internal MCP supplies untrusted input separately from trusted host decisions. */
      managed(
        version: string,
        logger?: Logger,
      ): {
        propose(
          input: unknown,
          options: Cancellation & Store & { context: C; preview: boolean },
        ): Promise<Result<unknown> & { usage: Usage }>;
        decide(
          options: DecisionInput & Cancellation & Store & { context: C },
        ): Promise<Result<unknown> & { usage: Usage }>;
      };
      prepare: (
        input: unknown,
        context: C,
        signal?: AbortSignal,
        preview?: boolean,
      ) => Promise<{
        terms?: Terms;
        commit: (options: Write<C>) => Promise<{ status: 'completed'; result: unknown } | { status: 'not_executed' }>;
      }>;
    };
  };

export type Tools<C> = Record<string, Read<C> | Action<C>>;

// An untyped callback imposes no requirements of its own.
type TypedCheck<F> = F extends (context: infer C) => boolean
  ? unknown extends C
    ? (context: object) => boolean
    : F
  : never;

// Collect the predicates before inferring their common parameter. This keeps
// alternatives within one tool intact and requires every registered tool's services.
type AccessChecks<T extends Tools<never>> = T extends unknown
  ? T[keyof T & (string | number)][typeof handlers]['allowed']
  : never;

/**
 * The context shared by all tools in a registry. Use `ToolServices<typeof tools>`
 * to type a host function that supplies the context for chat or MCP.
 */
export type ToolServices<T extends Tools<never>> =
  TypedCheck<AccessChecks<T>> extends (context: infer C extends object) => boolean ? C : object;

// An open dictionary may be empty. Only a required action guarantees that every question needs storage.
type ActionKeys<T> = {
  [K in keyof T & string]: T[K] extends Action<never> ? K : never;
}[keyof T & string];

export type HasKnownAction<T> = string extends keyof T ? false : [ActionKeys<T>] extends [never] ? false : true;

export type ModelTool = {
  read: boolean;
  description: string;
  label?: string;
  inputSchema: ObjectSchema;
  outputSchema: () => unknown;
};

/** Show the summary, changes and warnings to the person deciding whether to approve. */
type Offer = {
  toolId: string;
  expiresAt: number;
  summary: string;
  changes: Record<string, unknown>;
  warnings?: string[];
};

/** Model requests in this call. A token count is undefined if any request omitted it or reported an invalid count. */
export type Usage = {
  requests: number;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  totalTokens: number | undefined;
};

/**
 * SDK calls always include usage. Host-created results may omit it.
 * Read output on completion. Only executed confirms a write. For pending, show the
 * offer and use its actionId for the decision. For outcome_unknown, check the actionId with the service.
 */
export type Result<T = string, Changes = unknown> = { threadId?: string; usage?: Usage } & (
  | { status: 'completed'; output: T; actionId?: never }
  | (Offer & { status: 'pending'; actionId: string; changes: Changes; output?: never })
  | { status: 'executed' | 'rejected' | 'not_executed'; actionId: string; output: string }
  | { status: 'outcome_unknown'; actionId: string; output?: never }
);

export type Stop = {
  stop: 'error' | 'thread_conflict' | 'max_steps' | 'limit';
  limitReason?: 'request_size' | 'token_budget';
};

type History = { role: 'user' | 'assistant'; content: string; readonly [key: string]: JSONValue | undefined }[];

type HistoryOnly = {
  usage?: Usage;
  threadId?: string;
  status: null;
  history: History;
  actionId?: never;
  output?: never;
};

/** Saved chat messages and the latest result. A null status means no current result is available. */
export type Restored<T = string> = { threadId: string; history: History } & (Result<T> | HistoryOnly);

export type TurnResult = ((Result<unknown> | HistoryOnly) & { usage: Usage }) | Stop | null;

type ActionStatus = Extract<Result, { actionId: string; output: string }>['status'];

type ReceiptStatus = 'completed' | 'declined' | 'not_executed';

/** An ordered message. Only retained assistant messages can include recent lookup inputs and results. */
export type Message = {
  messageId: number;
  role: 'user' | 'assistant';
  content: string;
  tools?: { name: string; input: Record<string, JSONValue>; output: JSONValue; toolId?: string }[];
};

/** An open goal and its constraints. */
export type CompressionGoal = { goal: string; constraints: string[] };

/** Unverified background and open goals through the indicated assistant message. Preserve version unchanged when present. */
export type Compression = { messageId: number; version?: number; summary: string; goals: CompressionGoal[] };

/** The active window and execution state. On save, version identifies the previous commit. */
export type Thread = {
  state: string;
  messages: Message[];
  compression?: Compression;
  version: number;
};

/** Store threads under IDs scoped to the authorized caller. */
export interface ThreadStorage {
  /** Return the committed thread, or undefined if absent. */
  load(id: string): Promise<Thread | undefined>;
  /** Match version (zero creates) and commit the next version atomically. added contains only new messages. Return false only on conflict. */
  save(id: string, thread: Thread, added: Message[]): Promise<boolean>;
}

type Call = { name: string; args: Record<string, JSONValue> };

export type Attachment = { mediaType: string; data: Uint8Array; filename?: string };

export type ReadPair = { call: Call; result: JSONValue };

export type Entry = ReadPair | { user: string; assistant: string; previousReads?: ReadPair[] };

/** A stage reported while a turn is running. */
export type ProgressStage = 'compress' | 'generate' | 'tool' | 'read' | 'preview';

/** An event emitted while streaming a turn. */
export type StreamEvent =
  { type: 'progress'; stage: ProgressStage; description?: string } | { type: 'text'; text: string } | { type: 'reset' };

/** A live turn stream paired with the authoritative final result. */
export type StreamResult<T = string> = {
  stream: AsyncIterable<StreamEvent>;
  result: Promise<Result<T>>;
  /** Cancel the underlying turn and wait for cleanup when stopping early. */
  close: () => Promise<void>;
};

export type StreamObserver = {
  onProgress?: (stage: ProgressStage, description?: string) => void;
  onTool?: (toolName?: string) => void;
  onText?: (delta: string) => void;
  onReset?: () => void;
};

export type Inference = {
  generate: string;
  history: Entry[];
  compress?: string;
  classify?: boolean;
  tier?: keyof ModelTiers;
  answerOnly?: boolean;
  hintedGenerate?: string;
  stream?: boolean;
  screen?: string;
};

export type Catalog = ReadonlyMap<string, ModelTool>;

export type Model = LanguageModelV4 | Pick<LanguageModelV4, 'doGenerate'>;

export type Binding<Model extends string> = {
  run(
    model: Model,
    input: Record<string, unknown>,
    options: { gateway: { id: string; skipCache: boolean; collectLog: boolean } },
  ): Promise<unknown>;
};

export type DecisionInput = { actionId: string; action: 'approve' | 'reject' };

export type Store = { storage: ThreadStorage };

export type Operation =
  | { op: 'run'; question: string }
  | { op: DecisionInput['action']; actionId: string }
  | { op: 'restore'; conversation: boolean; structured?: boolean }
  | { op: 'propose'; proposal: { name: string; args: unknown } };

export type ThreadSelection =
  { threadId?: string | undefined; newThreadId?: never } | { newThreadId: string; threadId?: never };

export type QuestionControls = Controls & ThreadSelection;

export type ChatRequest =
  ({ question: string } & ThreadSelection) | { threadId: string; restore: true } | DecisionInput;

type ApprovalTiming = {
  /** Only a trusted host can explicitly skip approval for this operation. */
  preview?: boolean;
  /** Time to approve each offer, in positive whole milliseconds. Defaults to 15 minutes. */
  approvalTimeoutMs?: number;
};

export type HttpControls = Partial<Store> &
  ApprovalTiming & {
    instructions?: string;
    ephemeral?: Record<string, JSONValue>;
    /** Override the agent’s IANA time zone for this question. */
    timeZone?: string;
    tokenBudget?: number;
  };

export type Cancellation = { signal?: AbortSignal };

export type Controls<O extends ObjectSchema = ObjectSchema> = HttpControls &
  Cancellation & {
    files?: readonly (Attachment | Blob)[];
    output?: O;
  };

export type Command = {
  dialogue?: History;
  save?: { messages: Message[]; state: unknown; added: number; compressionJson?: string };
  routing?: {
    classification: 'selected' | 'below_threshold' | 'invalid';
    tier: 'routine' | 'reasoning' | 'advanced';
    confidence?: number;
  };
  compressionOutcome?:
    'accepted' | 'invalid' | 'unavailable' | 'skipped_budget' | 'skipped_request_size' | 'skipped_oversized_pair';
} & (
  | { preview: Call }
  | { prepare: Call }
  | { claim: true }
  | { execute: Call; revision: string | null; actionId: string }
  | { pending: Offer; actionId: string }
  | { empty: true }
  | Inference
  | { read: Call; callIndex?: number }
  | { complete: string; status?: never }
  | { complete: string; status: ActionStatus; actionId: string }
  | Stop
  | { stop: 'outcome_unknown'; actionId: string }
);

/** A single structured diagnostic with no prompt, arguments, results or credentials. */
export type LogEntry = {
  message: string;
  durationMs: number;
  event: 'generate' | 'read' | 'preview' | 'execute' | 'routing' | 'compression' | 'turn';
  /** Number of reviewer exceptions and timeouts, present on turn logs only when positive. */
  reviewFailures?: number;
  operation?: Operation['op'];
  tool?: string;
  purpose?: 'classify' | 'compress';
  tier?: 'routine' | 'reasoning' | 'advanced';
  classification?: 'selected' | 'below_threshold' | 'invalid';
  confidence?: number;
  compressionOutcome?: Command['compressionOutcome'];
  tokens?: number;
  totalTokens?: number;
  finishReason?: Stop['stop'] | 'completed' | 'pending' | 'outcome_unknown';
  actionStatus?: ReceiptStatus;
  limitReason?: Stop['limitReason'];
  failed?: boolean;
};

export type LogFields = Omit<LogEntry, 'message' | 'durationMs'>;

/** Pass console or an application logger. NestJS uses log instead of info. */
export type Logger = {
  debug(entry: LogEntry): unknown;
  warn(entry: LogEntry): unknown;
  error(entry: LogEntry): unknown;
} & ({ info(entry: LogEntry): unknown } | { log(entry: LogEntry): unknown });

export type ActionOptions<C extends object, T = Tools<C>> = {
  logger?: Logger;
  version: string;
  tools: Tools<C> & T;
};

type ModelTiers = Record<'routine' | 'reasoning' | 'advanced', Model>;

/** Public tool metadata, with no execution functions or host context. */
export type PluginTool = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JSONSchema7;
  /** Public output schema from the Standard Schema converter, targeting JSON Schema draft 2020-12. */
  readonly outputSchema?: Readonly<ReturnType<StandardJSONSchemaV1.Converter['output']>>;
};

/** A fresh lookup with the original public arguments and result. */
export type PluginRead = {
  readonly tool: PluginTool;
  readonly args: Readonly<Call['args']>;
  readonly result: JSONValue;
};

/** An isolated snapshot of one ordinary request, shared across registered hooks. */
export type BeforeGenerateInput = {
  readonly question: string;
  /** Zero-based answer generation number, including retries. Separate from the maxSteps budget. */
  readonly step: number;
  readonly tools: readonly PluginTool[];
  /** Only during this hook, access complete, authorized public reads from this turn in call order. */
  readonly getReads: () => readonly PluginRead[];
  /** The model must answer without requesting more tools. */
  readonly answerOnly: boolean;
};

/** Changes for one model request. Neither the tool results nor saved conversation are edited. */
export type BeforeGenerateOutput = {
  /** Intersect with the available names. An empty list offers no tools. */
  readonly activeTools?: readonly string[];
  /** Text for the model only. The app's tool context stays private. */
  readonly context?: string;
  /** Append a note to a lookup. Index into getReads(), starting at zero. */
  readonly notes?: readonly { readonly readIndex: number; readonly text: string }[];
  /** Display a different public JSON value to this model request only. */
  readonly replacements?: readonly { readonly readIndex: number; readonly result: JSONValue }[];
  /** Propose an answer from a complete fresh batch for review. Structured answers require JSON text and pass normal output validation. */
  readonly answer?: string;
};

type PluginHooks = {
  /** Review validated calls before dispatch and answers before delivery.
   * Rejecting a direct answer falls back to the model at the same step.
   */
  readonly afterGenerate?: (
    input: Omit<BeforeGenerateInput, 'answerOnly'> & {
      readonly calls: readonly { readonly name: string; readonly args: PluginRead['args'] }[];
      readonly text?: string;
    },
  ) => { readonly retry: { readonly feedback: string } } | void;

  /** Add a safe validation hint. Only read arguments can be corrected and rechecked. */
  readonly onValidationError?: (
    input: Pick<BeforeGenerateInput, 'question' | 'step'> &
      Pick<PluginRead, 'tool' | 'args'> & {
        readonly issue: { readonly path: readonly (string | number)[]; readonly message: string };
      },
  ) =>
    | { readonly args: PluginRead['args']; readonly feedback?: never }
    | { readonly feedback: string; readonly args?: never }
    | void;

  /** Adjust one ordinary model request before admission. Return nothing to leave it unchanged. */
  readonly beforeGenerate?: (input: BeforeGenerateInput) => BeforeGenerateOutput | void;
};

type AwaitableHooks = {
  [K in keyof PluginHooks]: NonNullable<PluginHooks[K]> extends (input: infer I) => infer O
    ? (input: I) => Maybe<O | void>
    : never;
};

/**
 * Trusted local code. Register only plugins allowed to see the question and all public reads.
 * Supply `{ id, hooks }` with any subset of these callbacks. Return nothing to keep the default.
 *
 * - `beforeGenerate(input: BeforeGenerateInput)` returns a `BeforeGenerateOutput` for one request.
 * - `onValidationError({ question, step, tool, args, issue })` returns `{ feedback }` or complete
 *   read `{ args }` for revalidation. The issue has a field/index path and a generic message.
 * - `afterGenerate({ question, step, tools, getReads, calls, text })` returns `{ retry: { feedback } }`
 *   to reject a validated batch of `{ name, args }` calls or an answer (`text` with empty `calls`).
 *   A rejected direct answer falls back to the model. Review its response at the same `step`.
 *
 * For callbacks returning promises use `AgentPlugin<'async'>` and supply `timeoutMs`
 * (1–60,000 milliseconds per hook). Late results are ignored and read access expires.
 */
export type AgentPlugin<Mode extends 'sync' | 'async' = 'sync'> = {
  /** A stable name unique within this agent, for example measurements. */
  readonly id: string;
} & (Mode extends 'async'
  ? {
      /** Opt into awaiting native promises. Use a positive integer up to 60,000 milliseconds per hook. */
      readonly timeoutMs: number;
      readonly hooks: AwaitableHooks;
    }
  : { readonly hooks: PluginHooks });

export type PluginChanges = {
  feedback?: string;
  activeTools?: string[];
  context?: string;
  notes?: Record<number, string>;
  replacements?: Record<number, JSONValue>;
  answer?: string;
  retry?: { feedback: string };
  args?: Call['args'];
};

export type PluginAccess = {
  getReads: BeforeGenerateInput['getReads'];
  readCount: () => number;
};

export type PluginCallback = {
  call: (input: object) => unknown;
  timeoutMs?: number;
};

export type PluginReply = { wire: string; reads: boolean };

export type PluginRequest = { offered: string; outputs: ReadonlyMap<string, string> };

export type ModelOptions = (
  | { model: Model | ModelTiers; router?: never }
  | {
      model: ModelTiers;
      /** Classify each question with this model. Defaults to the routine model. */
      router: Model;
    }
) & {
  /** Run trusted local hooks in registration order. */
  plugins?: readonly (AgentPlugin | AgentPlugin<'async'>)[];
  limits?: {
    /** Steps per question (1–255, default 5). If the last step ends in a completed or duplicate lookup, the model gets one extra reply without tools. */
    maxSteps?: number;
  };
  /** Include the turn start time and weekday in this IANA time zone. Omit to send no clock. */
  timeZone?: string;
};

export type AgentOptions<C extends object, T = Tools<C>> = ModelOptions & Partial<ActionOptions<C, T>>;
