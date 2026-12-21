import { operationDetails } from './confirmation.js';
import { bindEntry, type ReadCall } from './call.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import {
  finalOutput,
  checkedOutput,
  type FinalOutput,
  type OutputPolicy,
  type Projection,
  type Fields,
} from './output.js';
import { emptyInput, type ToolInput, type ArgumentsOf } from './input.js';
import { displaySchema, inspectAction } from './preview.js';
import { pageToolResult, pagedInput, pagedOutput } from './result-page.js';
import type { SchemaView } from './schema.js';
import type { ActionContext, ToolContext } from '../types/tool.js';
import { policy, policyText } from '../wasm.js';
import { availability } from './access.js';
import { checkKeys } from '../utils/options.js';
import { AccessRevoked, available, type Availability, pairedDescription, operationKeys } from './contract.js';
import { bindOperation, previewRead, ToolKind, type Operation } from './define.js';

// Only actions that opt into chat consultation have a derived read.
const consultations = new WeakMap<object, Resolved>();
const chatPairs = new WeakMap<object, Map<string, PreviewPair>>();
type PreviewPair = { read: string; action: string; description: string; pairedRead: string; pairedAction: string };

export const publicOutput = Symbol('public output schema');
export const bind = Symbol('bind operation');
export const actionDefinition = Symbol('portable action');
declare const actionInput: unique symbol;
/** An action registered with tool() that retains its input schema and required application context. */
export type PortableAction<
  C extends object,
  S extends ToolInput = ToolInput,
  Output = unknown,
  Preview extends boolean = boolean,
> = ToolOperation<C> & {
  /** @hidden */
  readonly [actionInput]?: { schema: S; output: Output; preview: Preview };
  /** @hidden */
  readonly [actionDefinition]: true;
};
declare const readInput: unique symbol;
const readDefinition = Symbol('portable read');
/** A read registered with tool() that retains its input schema, result type and required context. */
export type PortableRead<
  C extends object,
  Value,
  S extends ToolInput = ToolInput,
  Paged extends boolean = boolean,
> = ToolOperation<C> &
  ReadCall<C, Value, S, Paged> & {
    /** @hidden */
    readonly [readInput]?: { schema: S; value: Value; paged: Paged };
    /** @hidden */
    readonly [readDefinition]: true;
  };

declare const requiresContext: unique symbol;
/** A reusable tool definition that receives its name from the key in the application's tool map. */
export interface ToolOperation<C extends object = object> {
  /** @hidden */
  readonly [requiresContext]?: (context: C) => void;
  /** @hidden */
  [bind](name: string, io: SchemaView): ReturnType<typeof bindOperation>;
  readonly title?: string;
  /** @hidden */
  readonly [publicOutput]?: () => Record<string, unknown> | undefined;
}

// Handlers consume context contravariantly, so a catalog requires all
// services used by any of its entries, while preserving its exact keys.
/** Reusable tools. Use satisfies Tools to preserve each tool’s service requirements, or Tools<C> for a shared context. */
export type Tools<C extends object = never> = Record<string, ToolOperation<C>>;
/** The combined application context required by every tool in a map. */
export type ToolServices<T extends Tools> = T[keyof T & string] extends ToolOperation<infer C> ? C : never;

const toolKeys = [...operationKeys, 'previewInChat', 'paginate', 'outputSchema'] as const;
type ToolKeys<T> = Record<Exclude<keyof T, (typeof toolKeys)[number] | symbol>, never>;
// Narrow both halves before contextual typing so reads and actions infer distinct execution contexts.
type InputOf<S> = S extends ToolInput ? S : typeof emptyInput;
type Explicit<
  S extends ToolInput | undefined,
  Result,
  C = unknown,
  Output = FinalOutput<Result>,
  Raw = unknown,
  K extends ToolKind = ToolKind,
  Action = ActionContext<C>,
> = Extract<Operation<InputOf<S>, Result, C, FinalOutput<Result>, Action>, { kind?: K }> &
  Extract<
    | ({ kind?: ToolKind.Read; paginate?: boolean } & OutputPolicy<
        Output,
        Raw,
        [ArgumentsOf<InputOf<S>>, ToolContext<C>]
      >)
    | ({ kind?: ToolKind.Action; paginate?: never } & Projection<FinalOutput<Result>, Raw>)
    | { kind: ToolKind.Proposal; paginate?: never; outputSchema?: never },
    { kind?: K }
  > & {
    [previewRead]?: boolean;
    /** A synchronous availability check on the current host context. */
    enabled?: Availability<C>;
    /** Human-readable label for app and MCP displays. */
    title?: string;
    description: string;
    name?: never;
    /** @hidden */
    readonly [bind]?: never;
    needsApproval?: never;
  } & ({ inputSchema: S } | ([S] extends [undefined] ? { inputSchema?: never } : never));

type Resolved = Explicit<ToolInput, unknown> & { kind: ToolKind };
type Paging<T> = 'paginate' extends keyof T ? Extract<T['paginate'], boolean> : false;

/**
 * Declare a portable read, proposal or confirmed action. The map key supplies its name.
 * @param options - An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts.
 * @since 0.1.0
 */
export function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Output = FinalOutput<Result>,
  Raw = unknown,
  const T extends object = object,
>(
  options: T &
    ToolKeys<T> &
    Explicit<S, Result, C, Output, Raw, ToolKind.Read> & {
      outputSchema: StandardSchemaV1<Raw, Output>;
    },
): PortableRead<C extends object ? C : object, Output, InputOf<S>, Paging<T>>;
export function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Output = FinalOutput<Result>,
  Raw = unknown,
  const T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, Output, Raw, ToolKind.Read>,
): PortableRead<C extends object ? C : object, NoInfer<Output>, InputOf<S>, Paging<T>>;
export function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Raw = Fields,
  const T extends object = object,
>(
  options: T &
    ToolKeys<T> &
    Explicit<
      S,
      Result,
      C,
      unknown,
      Raw,
      ToolKind.Action,
      ActionContext<C> & { readonly expectedVersion: string; readonly idempotencyKey: string }
    > & { approval?: never },
): PortableAction<
  C extends object ? C : object,
  InputOf<S>,
  T extends { outputSchema: StandardSchemaV1<unknown, infer V> }
    ? V
    : T extends { toModelOutput: (...args: never[]) => infer V }
      ? Awaited<V>
      : never,
  T extends { preview: unknown } | { previewInChat: unknown } ? true : false
>;
export function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Raw = Fields,
  const T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, unknown, Raw, ToolKind.Action>,
): PortableAction<
  C extends object ? C : object,
  InputOf<S>,
  T extends { outputSchema: StandardSchemaV1<unknown, infer V> }
    ? V
    : T extends { toModelOutput: (...args: never[]) => infer V }
      ? Awaited<V>
      : never,
  T extends { preview: unknown } | { previewInChat: unknown } ? true : false
>;
export function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Raw = Fields,
  const T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, unknown, Raw, ToolKind.Action | ToolKind.Proposal>,
): ToolOperation<C extends object ? C : object>;
export function tool(options: object): unknown {
  checkKeys(options, toolKeys, 'tool');
  // Resolve getters once so the policy checked here is also the one dispatched.
  const raw = { ...options };
  const consultable = 'previewInChat' in raw;
  if (consultable) {
    if ('preview' in raw || typeof raw.previewInChat !== 'function')
      throw new TypeError('Provide either preview or previewInChat as a function');
    Object.assign(raw, { preview: raw.previewInChat });
  }
  const definition = (
    'kind' in raw ? raw : { ...raw, kind: 'preview' in raw || 'approval' in raw ? ToolKind.Action : ToolKind.Read }
  ) as Resolved;
  for (const key of [bind, ...toolKeys]) {
    if (key in options && !Object.hasOwn(raw, key))
      throw new TypeError('Tool policies must be own enumerable properties');
  }
  if (definition.inputSchema === undefined) definition.inputSchema = emptyInput;
  if (definition.title !== undefined && (typeof definition.title !== 'string' || !definition.title.trim()))
    throw new TypeError('Expected a nonempty tool title');
  const immediate = definition.approval === 'not_required';

  if (consultable) {
    if (definition.kind !== ToolKind.Action || immediate)
      throw new TypeError('previewInChat requires an action with an approval preview');
    delete definition.previewInChat;
  }
  if (definition.kind === ToolKind.Action) {
    const { approval, preview } = definition;
    if ('approval' in definition && !immediate && typeof approval !== 'function')
      throw new TypeError('Omit approval to require confirmation, or provide a function or "not_required"');
    if ((!immediate || 'preview' in definition) && typeof preview !== 'function')
      throw new TypeError('Actions requiring approval need a preview');
  } else if ('approval' in options || 'preview' in options) {
    throw new TypeError('Only actions accept approval and preview');
  }
  const { enabled } = definition;
  if (enabled !== undefined && typeof enabled !== 'boolean' && typeof enabled !== 'function')
    throw new TypeError('Expected a boolean or synchronous enabled predicate');
  const { execute, kind } = definition;
  if (typeof execute === 'function') {
    definition.execute = (input: object, request: ToolContext<unknown>) => {
      if (kind === ToolKind.Read && !available(enabled, request.context)) throw new AccessRevoked();
      return finalOutput(execute(input, request), request.abortSignal);
    };
  }
  const entry = register(definition);
  if (consultable) consultations.set(entry[bind], definition);
  if (kind !== ToolKind.Read) return entry;
  // A standalone read needs no stable action name. Bind lazily so chat-only
  // declarations do not have to compile a second schema.
  let invoke: ReturnType<typeof bindEntry>['direct'] | undefined;
  const read = Object.assign((...args: [input?: unknown, options?: object]) => {
    invoke ??= bindEntry('read', entry, false, entry[bind]('read', 'input')).direct;
    return invoke(...args);
  }, entry);
  reads.set(read, entry);
  return Object.freeze(read);
}

const reads = new WeakMap<object, ToolOperation>();

// Preserve the original declaration when a named binding is reused by an adapter.
export const boundSources = new WeakMap<object, { name: string; source: ToolOperation<never> }>();
function original<T extends object>(name: string, entry: T): T {
  const bound = boundSources.get(entry);
  if (!bound) return entry;
  if (bound.name !== name) throw new TypeError('Cannot rename a bound tool: ' + bound.name);
  return bound.source as T;
}
// Derive reads only in the chat snapshot, never for direct binding or MCP.
export function chatTools(tools: Tools<object>): Tools<object> {
  const entries = namedTools(tools).map(({ name, entry }) => ({ name, entry, source: consultations.get(entry[bind]) }));
  const result: Tools<object> = Object.create(null);
  if (!entries.some(({ source }) => source)) {
    for (const { name, entry } of entries) result[name] = entry;
    return result;
  }
  const core = policy(JSON.stringify(entries.map(({ name, source }) => [name, source?.description])));
  const generated: PreviewPair[] | string = JSON.parse(policyText(core, core.chat_previews()));
  if (typeof generated === 'string') throw new TypeError('Duplicate tool: ' + generated);
  const pairs = new Map<string, PreviewPair>();
  for (const pair of generated) {
    pairs.set(pair.read, pair);
    pairs.set(pair.action, pair);
  }
  for (const { name, entry, source } of entries) {
    if (source?.kind === ToolKind.Action) {
      const { read, description } = pairs.get(name)!;
      result[read] = register(
        {
          kind: ToolKind.Read,
          [previewRead]: true,
          enabled: source.enabled,
          description,
          inputSchema: source.inputSchema,
          async execute(input: ArgumentsOf<ToolInput>, request: ToolContext<unknown>) {
            const { preview } = await inspectAction(source, input, request);
            const { revision: _, ...display } = preview!;
            return display;
          },
        },
        displaySchema,
      );
    }
    result[name] = entry;
  }
  chatPairs.set(result, pairs);
  return result;
}

function register(options: Resolved, output?: ToolOperation[typeof publicOutput]): ToolOperation {
  if (bind in options) throw new TypeError('Cannot redefine a registered operation');
  if ('paginate' in options && (options.kind !== ToolKind.Read || typeof options.paginate !== 'boolean'))
    throw new TypeError('Only reads can paginate');
  // Validate the public result once, before pagination.
  if ('outputSchema' in options) {
    if (options.kind === ToolKind.Read && typeof options.execute === 'function' && options.outputSchema) {
      const { outputSchema, execute, ...rest } = options;
      options = { ...rest, execute: checkedOutput(outputSchema, execute) };
      output = () => outputShape(outputSchema);
    } else if (
      options.kind === ToolKind.Action &&
      typeof options.toModelOutput === 'function' &&
      options.outputSchema
    ) {
      const { outputSchema, toModelOutput, ...rest } = options;
      options = { ...rest, toModelOutput: checkedOutput(outputSchema, toModelOutput) };
      output = () => outputShape(outputSchema);
    } else throw new TypeError('Only reads and projected actions accept outputSchema');
  }
  const { paginate, ...definition } = options;
  const implicit = definition.inputSchema === emptyInput;
  if (paginate) {
    const { inputSchema, execute } = definition;
    if (typeof execute !== 'function') throw new TypeError('A tool needs an execute handler');
    definition.inputSchema = pagedInput(inputSchema);
    definition.execute = async (args: unknown, request: ToolContext<unknown>) => {
      const { cursor, ...input } = args as Record<string, unknown>;
      return pageToolResult(await execute(input, request), typeof cursor === 'string' ? cursor : null);
    };
  }
  if (!Object.values(ToolKind).includes(definition.kind)) throw new TypeError('Unknown tool kind');
  return Object.freeze({
    ...(definition.kind === ToolKind.Action && { [actionDefinition]: true }),
    ...(definition.kind === ToolKind.Read && { [readDefinition]: true }),
    [availability]: definition.enabled,

    [publicOutput]: paginate && output ? () => pagedOutput(output()) : output,
    ...(definition.title && { title: definition.title }),
    [bind](name: string, io: SchemaView) {
      const operation = bindOperation({ ...definition, name }, io);
      if (definition.enabled !== undefined) Object.assign(operation, { [availability]: definition.enabled });
      if (implicit && io === 'input')
        operationDetails.set(operation, { ...operationDetails.get(operation), implicit: true });
      if (definition.title) Object.assign(operation, { title: definition.title });
      // Chat summaries describe a single record shape, never a page union.
      if (io === 'model' && !paginate && definition.kind === ToolKind.Read && output) {
        const schema = output();
        if (schema) Object.assign(operation, { [publicOutput]: schema });
      }
      return operation;
    },
  } satisfies ToolOperation & { [availability]: Availability | undefined });
}

// Transforms and validation-only schemas may have no JSON output representation.
function outputShape(schema: StandardSchemaV1) {
  try {
    const spec = schema['~standard'] as Partial<ToolInput['~standard']>;
    const shape = spec.jsonSchema?.output({ target: 'draft-2020-12' });
    if (shape && typeof shape === 'object' && !Array.isArray(shape)) return shape;
  } catch {
    return;
  }
}

export function bindTool(name: string, entry: object, io: SchemaView) {
  if (!(bind in entry)) return undefined;
  checkKeys(entry, ['title'], 'registered tool');
  if (typeof entry[bind] !== 'function') throw new TypeError('Cannot override a registered operation');
  return (entry as ToolOperation)[bind](name, io);
}

// A host may combine catalogs or rename operations. A name alone never establishes a pair.
function linkDescriptions(operation: { name: string; description: string }, pair: PreviewPair) {
  const { read, action } = pair;
  const { name, description } = operation;
  Object.assign(operation, {
    [pairedDescription](visible: ReadonlySet<string>) {
      if (!visible.has(read) || !visible.has(action)) return description;
      return name === read ? pair.pairedRead : pair.pairedAction;
    },
  });
}

// Preserve the map's order for declaration and classify names consistently across providers.
export function namedTools<T extends object>(tools: Record<string, T>) {
  if (!tools || typeof tools !== 'object' || Array.isArray(tools))
    throw new TypeError('Use a tools map keyed by name with tool()');
  return Object.entries(tools).map(([name, raw]) => {
    const value = (reads.get(raw) ?? raw) as T;
    const entry = original(name, value);
    if (!name.trim() || name === '__proto__' || !entry || typeof entry !== 'object')
      throw new TypeError('Invalid tool name or definition: ' + name);
    return { name, entry, value };
  });
}

export function toolEntries<T extends object>(tools: Record<string, T>) {
  const pairs = chatPairs.get(tools);
  return namedTools(tools).map(({ name, entry }) => {
    const operation = bindTool(name, entry, 'model');
    const pair = pairs?.get(name);
    if (operation && pair) linkDescriptions(operation, pair);
    return { name, entry, operation };
  });
}
