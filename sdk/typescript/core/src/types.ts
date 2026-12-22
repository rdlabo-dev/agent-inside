import type { StandardSchemaV1, StandardJSONSchemaV1 } from '@standard-schema/spec';
import type { Experimental_DecisionModelV4, LanguageModelV4, LanguageModelV4Prompt, JSONValue } from '@ai-sdk/provider';
import type { handlers } from './handlers.js';

export type Schema<I = unknown> = StandardSchemaV1<I, unknown> & {
  readonly '~standard': { readonly jsonSchema?: StandardJSONSchemaV1.Converter };
};

export type ObjectSchema = Schema<object>;

export type Input<S extends Schema> = StandardSchemaV1.InferInput<S>;

export type Output<S extends Schema> = StandardSchemaV1.InferOutput<S>;

type Maybe<T> = T | Promise<T>;

/** Trusted per-call application state passed to tool callbacks. */
export type ToolContext<C> = { context: C };

export type RunAccess<C, Options> = object extends C
  ? [options?: Options & { context?: C }]
  : [options: Options & ToolContext<C>];

/** Arguments for a direct read. Supply { context } when the tool requires application state. */
export type Access<C> = RunAccess<C, ToolContext<C>>;

/** A lookup shared by chat and MCP. Set enabled explicitly to allow MCP access. */
export type Read<C> = {
  readonly id?: string;
  readonly description: string;
  readonly inputSchema: ObjectSchema;
  readonly outputSchema: Schema;
  readonly enabled?: boolean | ((context: C) => boolean);
  /** @internal Core and MCP recheck the enabled policy at each boundary. */
  allowed: (context: C) => boolean;
  /** @internal Accept untrusted arguments from adapters. Apps call the typed function directly. */
  invoke: (input: unknown, context: C, name?: string, logger?: Logger) => Promise<unknown>;
};

type Terms = { revision: string; summary: string; changes: Record<string, unknown>; warnings?: string[] };

type Offer = { preview: Omit<Terms, 'revision'>; hash: string };

type DirectResult<O extends Schema> = Output<O> | { status: 'not_executed' };

type DirectAction<I extends ObjectSchema, O extends Schema, C> = {
  (input: Input<I>, ...options: RunAccess<C, { preview?: false; hash?: never }>): Promise<DirectResult<O>>;
  (
    input: Input<I>,
    options: { preview: true; hash?: undefined } & (object extends C ? { context?: C } : ToolContext<C>),
  ): Promise<Offer>;
  (
    input: Input<I>,
    options: { preview: true; hash?: string } & (object extends C ? { context?: C } : ToolContext<C>),
  ): Promise<Offer | DirectResult<O>>;
};

type Preview<I extends ObjectSchema, C> = (args: Output<I>, options: ToolContext<C>) => Maybe<Terms>;

type Outcome = { status: 'completed'; text?: string } | { status: 'not_executed' };

type ActionContext<C> = ToolContext<C> & { actionId: string };

type Write<C> = ActionContext<C> & { revision: string };

type Definition<I extends ObjectSchema, O extends Schema, C> = {
  id?: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
  enabled?: boolean | ((context: C) => boolean);
};

export type Reader<I extends ObjectSchema, O extends Schema, C> = Definition<I, O, C> & {
  preview?: never;
  previewInChat?: never;
  reconcile?: never;
  execute: (input: Output<I>, options: ToolContext<C>) => Maybe<Input<O>>;
};

export type Writer<I extends ObjectSchema, O extends Schema, C> = Definition<I, O, C> &
  ({ preview: Preview<I, C>; previewInChat?: never } | { previewInChat: Preview<I, C>; preview?: never }) & {
    id: string;
    execute: (
      input: Output<I>,
      options: ToolContext<C> & { revision?: string; actionId?: string },
    ) => Maybe<Input<O> | { status: 'version_conflict' }>;
    reconcile?: (options: ActionContext<C>) => Maybe<'completed' | 'unknown' | 'not_executed' | Outcome>;
  };

/** A change requiring host approval when registered with an agent or MCP. */
export type Action<C, I extends ObjectSchema = ObjectSchema, O extends Schema = never> = ([O] extends [never]
  ? unknown
  : DirectAction<I, O, C>) &
  Omit<Read<C>, 'invoke' | 'inputSchema'> & {
    readonly id: string;
    readonly inputSchema: I;
    /** @internal Only the runtime can prepare or reconcile an action. */
    readonly [handlers]: {
      recoverable: boolean;
      inChat: boolean;
      prepare: (
        input: unknown,
        context: C,
      ) => Promise<{
        terms: Terms;
        commit: (options: Write<C>) => Promise<{ status: 'completed'; result: unknown } | { status: 'not_executed' }>;
      }>;
      reconcile: (
        options: ActionContext<C>,
      ) => Promise<{ status: 'completed' | 'unknown' | 'not_executed'; result?: unknown }>;
    };
  };

export type Tools<C> = Record<string, Read<C> | Action<C>>;

// A key can be known even when the app chooses its tool at runtime.
type ProposalFor<K, Tool> = Tool extends Action<never, infer I> ? { name: K; args: Input<I> } : never;

export type Proposal<T> = string extends keyof T
  ? { name: string; args: unknown }
  : { [K in keyof T & string]: ProposalFor<K, T[K]> }[keyof T & string];

// An open dictionary may be empty. Only a required action guarantees approval methods.
type ActionKeys<T> = {
  [K in keyof T & string]: T[K] extends Action<never> ? K : never;
}[keyof T & string];

export type HasKnownAction<T> = string extends keyof T ? false : [ActionKeys<T>] extends [never] ? false : true;

export type ModelTool = {
  read: boolean;
  description: string;
  inputSchema: ObjectSchema;
  outputSchema: () => unknown;
};

/** Show the summary, changes and warnings to the person deciding whether to approve. */
export type Interrupt = {
  expiresAt: number;
  summary: string;
  changes: Record<string, unknown>;
  warnings?: string[];
};

/** Inspect finishReason before reading output. For outcome_unknown, restore the thread before retrying a write. */
export type Result<T = unknown> = {
  output?: T;
  totalTokens?: number;
  limitReason?: 'request_size' | 'token_budget';
  threadId?: string;
  text: string | null;
} & (
  | { finishReason: 'interrupted'; interrupt: Interrupt; actionId: string; actionStatus?: never }
  | {
      finishReason: 'completed';
      interrupt?: never;
      actionId: string;
      actionStatus: 'completed' | 'declined' | 'not_executed';
    }
  | {
      finishReason: 'completed' | 'thread_conflict' | 'outcome_unknown' | 'error' | 'max_steps' | 'limit';
      interrupt?: never;
      actionId?: never;
      actionStatus?: never;
    }
);

/** Store opaque thread snapshots under IDs scoped to the authorized caller. */
export interface ThreadStorage {
  /** Run work exclusively for this thread until it settles, including across workers. */
  withLock<T>(id: string, work: () => Promise<T>): Promise<T>;
  /** Return the saved snapshot, or undefined for a new thread. */
  load(id: string): Promise<string | undefined>;
  /** Replace the snapshot atomically before resolving. */
  save(id: string, data: string): Promise<void>;
}

export type Review = {
  instructions: string;
  messages: LanguageModelV4Prompt;
  criteria: Record<string, string>;
};

/** Select a review criterion or return a null choice when the decision is inconclusive. */
export type DecisionProvider = (
  input: Review,
  signal?: AbortSignal,
) => Promise<{ choice: string | null; tokens?: number }>;

export type DecisionModel = Experimental_DecisionModelV4;

type Call = { name: string; args: Record<string, JSONValue> };

export type Attachment = { mediaType: string; data: Uint8Array; filename?: string };

export type Entry = { call: Call; result: JSONValue } | { user: string; assistant: string };

export type Inference = (
  | { generate: string; history: Entry[]; answerOnly?: boolean; actionsOnly?: boolean }
  | {
      review: string;
      agentBrief?: string;
      verdictRequest?: string;
      fields?: string[];
      sources?: boolean;
      history: Entry[];
      criteria: Record<string, string>;
      proposal: Call | { answer: string };
    }
) & { screen?: string };

export type Catalog = ReadonlyMap<string, ModelTool>;

export type Model = (LanguageModelV4 | Pick<LanguageModelV4, 'doGenerate'>) & { reviewer?: DecisionProvider };

export type Reviewer = DecisionProvider | DecisionModel | Model;

export type Binding<Model extends string> = {
  run(
    model: Model,
    input: Record<string, unknown>,
    options: { gateway: { id: string; skipCache: boolean; collectLog: boolean } },
  ): Promise<unknown>;
};

export type Decision = { actionId: string; approved: boolean };

export type Operation =
  | { op: 'run'; question: string }
  | { op: 'resume'; decision: Decision }
  | { op: 'restore' }
  | { op: 'propose'; proposal: { name: string; args: unknown } };

export type ChatRequest =
  { question: string; threadId?: string } | { threadId: string; restore: true } | ({ threadId: string } & Decision);

export type HttpControls = {
  instructions?: string;
  ephemeral?: Record<string, JSONValue>;
  tokenBudget?: number;
};

export type Cancellation = { signal?: AbortSignal };

export type Controls<O extends ObjectSchema = ObjectSchema> = HttpControls &
  Cancellation & {
    files?: readonly (Attachment | Blob)[];
    output?: O;
    onProgress?: (stage: string) => void;
  };

export type Initial<O extends ObjectSchema = ObjectSchema> = Controls<O> & {
  prior?: readonly (readonly [string, string])[];
};

export type Command =
  | { preview: Call }
  | { lookup: string; actionId: string }
  | { claim: true }
  | { execute: Call; revision: string; actionId: string }
  | { interrupt: Interrupt; actionId: string }
  | { empty: true }
  | Inference
  | { read: Call }
  | { complete: string; status?: never }
  | { complete: string; status: NonNullable<Result['actionStatus']>; actionId: string }
  | { stop: Exclude<Result['finishReason'], 'completed' | 'interrupted'>; limitReason?: Result['limitReason'] };

/** A single structured diagnostic with no prompt, arguments, results or credentials. */
export type LogEntry = {
  message: string;
  durationMs: number;
  event: 'generate' | 'tool.review' | 'answer.review' | 'read' | 'preview' | 'execute' | 'reconcile' | 'turn';
  operation?: Operation['op'];
  tool?: string;
  verdict?: string;
  tokens?: number;
  totalTokens?: number;
  finishReason?: Result['finishReason'];
  actionStatus?: Result['actionStatus'];
  limitReason?: Result['limitReason'];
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
  storage: ThreadStorage;
  tools: Tools<C> & T;
};

export type ModelOptions = { model: Model; reviewer?: Reviewer };

export type AgentOptions<C extends object, T = Tools<C>> = ModelOptions & Partial<ActionOptions<C, T>>;
