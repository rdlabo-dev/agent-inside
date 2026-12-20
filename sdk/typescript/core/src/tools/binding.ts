import { checkKeys, type ExactKeys } from '../utils/options.js';
import { reconcilers, resolveWrite } from './confirmation.js';
import { observe } from '../utils/observe.js';
import { dispatchCall } from './arguments.js';
import { toolOutcomes } from './outcomes.js';
import { previewers, actionStart, consumeApproval, modelOutput } from './terminal.js';
import type { ToolContext } from '../types/tool.js';
import { attachAdapter, type AdapterOptions } from './adapter.js';
import { AccessRevoked, available } from './contract.js';
import { ToolKind } from './define.js';
import { availabilityOf } from './access.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { pageToolResult } from './result-page.js';
import type { ToolInput } from './input.js';
import { expectedHash, PreviewMismatch, type ToolPreview } from './preview.js';
import {
  boundSources,
  type bind,
  type PortableRead,
  type PortableAction,
  publicOutput,
  namedTools,
  bindTool,
  type PortableTools,
  type ToolOperation,
  type ToolServices,
} from './registry.js';

type CallOptions<C> = AdapterOptions<C, ToolPreview>;
type DirectOptions<C> = Omit<ToolContext<C>, 'context' | 'toolCallId'> & {
  reauthorize?: () => Promise<void>;
  consumeApproval?: import('./preview.js').HostApproval;
} & (object extends C ? { context?: C } : { context: C });
type Options<Shape, O extends Shape> = object extends Shape
  ? [options?: O & ExactKeys<O, Shape>]
  : [options: O & ExactKeys<O, Shape>];
type InspectOptions<C> = Omit<DirectOptions<C>, 'consumeApproval'> & { hash?: never };
type Match<T, P extends boolean> =
  T extends PortableAction<never, ToolInput, unknown, true>
    ? true extends P
      ? { hash: string }
      : { hash?: string }
    : { hash?: never };
type Receipt<V> =
  | { status: 'confirmation_required' | 'not_executed' | 'outcome_unknown' | 'preview_mismatch' }
  | { status: 'completed'; outputOmitted: true }
  | ([V] extends [never] ? { status: 'completed' } : { status: 'completed'; output: V });
type Input<S extends ToolInput> = StandardSchemaV1.InferInput<S>;
type PageInput<S extends ToolInput> = (Input<S> extends Record<string, never> ? object : Input<S>) & {
  cursor?: string | null;
};
type Direct<T, P extends boolean> =
  T extends PortableRead<infer C, infer V, infer S, infer Paged>
    ? <O extends InspectOptions<C>>(
        input: Paged extends true ? PageInput<S> : Input<S>,
        ...options: Options<InspectOptions<C>, O>
      ) => true extends Paged ? ReturnType<typeof pageToolResult<V>> : Promise<V>
    : T extends PortableAction<infer C, infer S, infer V, infer HasPreview>
      ? (<O extends DirectOptions<C> & Match<T, P>>(
          input: Input<S>,
          ...options: Options<DirectOptions<C> & Match<T, P>, O>
        ) => Promise<Receipt<V>>) &
          (HasPreview extends true
            ? {
                preview<O extends InspectOptions<C>>(
                  input: Input<S>,
                  ...options: Options<InspectOptions<C>, O>
                ): Promise<{ preview: Omit<ToolPreview, 'revision'>; hash: string }>;
              }
            : object)
      : object;
type WithoutPreview<T> = {
  [K in keyof T]: T[K] extends PortableAction<never, ToolInput, unknown, false> ? K : never;
}[keyof T];
/** Named application calls that can also be passed to chat and MCP. */
export type BoundTools<T extends PortableTools, P extends boolean = false> = {
  readonly [K in keyof T]: T[K] extends { hasPreview: boolean }
    ? T[K]
    : T[K] & Direct<T[K], P> & ReturnType<typeof bindEntry<ToolServices<T>>>;
};

/** Call tools by name or pass the same map to an agent or MCP server.
 * Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only. */
export function bindTools<T extends Record<string, Pick<ToolOperation, typeof bind>>>(tools: T): BoundTools<T>;
export function bindTools<
  T extends Record<string, Pick<ToolOperation, typeof bind> & { hasPreview?: never }>,
  const P extends boolean = false,
>(tools: T, options?: { preview?: P & ([WithoutPreview<T>] extends [never] ? boolean : false) }): BoundTools<T, P>;
export function bindTools(tools: PortableTools, options: { preview?: boolean } = {}) {
  checkKeys(options, ['preview'], 'binding');
  const { preview = false } = options;
  if (typeof preview !== 'boolean') throw new TypeError('Expected a boolean preview setting');
  const entries = namedTools(tools).map(({ name, entry, value }) => {
    if (entry !== value && 'preview' in options) throw new TypeError('Tool already bound: ' + name);
    return [name, entry === value ? bindEntry(name, entry, preview) : value];
  });
  return Object.freeze(Object.fromEntries(entries));
}

function bindEntry<C extends object>(name: string, entry: ToolOperation<C>, requirePreview: boolean) {
  const operation = bindTool(name, entry, 'input');
  if (!operation) throw new TypeError('Use a portable tool with an explicit ToolKind');
  const { description, parameters } = operation;

  const availability = availabilityOf(entry);
  const enabled = (context: C) => available(availability, context);
  const kind = 'read' in operation ? ToolKind.Read : operation.operationKind;
  const inspect = previewers.get(operation);
  const hasPreview = !!inspect;
  if (requirePreview && kind === ToolKind.Action && !hasPreview)
    throw new TypeError('Action requires a preview: ' + name);
  const metadata = {
    name,
    kind,
    ...(entry.title !== undefined ? { title: entry.title } : {}),
    description,
    parameters,
    enabled: availability === undefined ? undefined : enabled,
    hasPreview,
    outputSchema: entry[publicOutput]?.(),
  };
  const invoke = async (
    args: unknown,
    options: Partial<CallOptions<C>> & { hash?: string },
    mode: 'direct' | 'adapter' | 'preview',
  ) => {
    checkKeys(
      options,
      [
        'context',
        'abortSignal',
        'progress',
        'reauthorize',
        ...(mode === 'adapter' || (mode === 'direct' && kind === ToolKind.Action) ? ['consumeApproval'] : []),
        ...(mode === 'direct' && hasPreview ? ['hash'] : []),
        ...(mode === 'adapter' ? ['onInvalidArguments', 'onActionStart'] : []),
      ],
      'tool invocation',
    );
    // TypeScript requires services whenever the declared context has required fields.
    const { context: services = {} as C } = options;
    if (!enabled(services)) throw new AccessRevoked();
    const consume = options.consumeApproval;
    // Hosts consume an approval for the current preview. Direct calls still need the caller's hash.
    const hostApproval = mode === 'adapter' && typeof consume === 'function';
    const hash = options.hash;
    if (
      kind === ToolKind.Action &&
      mode !== 'preview' &&
      ((requirePreview && !hostApproval) || hash !== undefined) &&
      (typeof hash !== 'string' || !hash)
    )
      throw new TypeError('Expected a preview hash for ' + name);
    const call = dispatchCall({ name, args });
    let dispatchedKey: string | undefined;
    let dispatched = false;
    const context = {
      context: services,
      [consumeApproval]: consume,
      [expectedHash]: hash,
      [actionStart](key?: string) {
        dispatched = true;
        dispatchedKey = key;
        observe(() => options.onActionStart?.());
      },
      abortSignal: options.abortSignal,
      progress: options.progress,
    };
    options.abortSignal?.throwIfAborted();
    if (!(await operation.validate(call, options.onInvalidArguments))) {
      if (mode === 'adapter') return undefined;
      throw new TypeError('Invalid arguments for ' + name);
    }
    if (options.reauthorize) await options.reauthorize();
    options.abortSignal?.throwIfAborted();
    // A direct result can outlive the grant checked before dispatch.
    const authorizeOutput = async () => {
      if (options.reauthorize) await options.reauthorize();
      context.abortSignal?.throwIfAborted();
      if (!enabled(context.context)) throw new AccessRevoked();
    };
    if ('read' in operation || mode === 'preview') {
      const result = 'read' in operation ? await operation.read(call, context) : await inspect!(call, context);
      if (mode !== 'adapter') await authorizeOutput();
      return result;
    }
    if (options.reauthorize) toolOutcomes.set(call, { end() {}, reauthorize: options.reauthorize });
    try {
      return modelOutput(
        operation,
        await operation.execute(call, context),
        mode === 'direct' ? authorizeOutput : undefined,
      );
    } catch (error) {
      if (error instanceof PreviewMismatch) return { status: 'preview_mismatch' };
      // Standalone transports have no thread to resume. Query the exact
      // dispatched claim once. Never manufacture a key or replay a write.
      const reconcile = reconcilers.get(operation);
      if (!reconcile || !dispatchedKey) {
        if (mode === 'direct' && dispatched) return { status: 'outcome_unknown' };
        throw error;
      }
      try {
        const { abortSignal } = options;
        abortSignal?.throwIfAborted();
        await options.reauthorize?.();
        abortSignal?.throwIfAborted();
        const status = await reconcile({
          idempotencyKey: dispatchedKey,
          context: services,
          abortSignal,
        });
        const resolution = resolveWrite(status);
        if (resolution === 'conflict') throw error;
        return resolution === 'completed' ? { status, outputOmitted: true } : { status };
      } catch (lookupError) {
        if (mode === 'direct') return { status: 'outcome_unknown' };
        throw lookupError;
      }
    }
  };
  const direct = (args: unknown, options: Partial<CallOptions<C>> = {}) => invoke(args, options, 'direct');
  const target =
    kind === ToolKind.Proposal ? {} : Object.defineProperty(direct, 'name', { writable: true, enumerable: true });
  const result: typeof metadata = Object.assign(
    target,
    metadata,
    hasPreview
      ? {
          preview: (args: unknown, options: Partial<CallOptions<C>> = {}) => invoke(args, options, 'preview'),
        }
      : {},
  );
  attachAdapter<C, ToolPreview>(result, (args, options) => invoke(args, options, 'adapter'));

  boundSources.set(result, { name, source: entry });
  return Object.freeze(result);
}
