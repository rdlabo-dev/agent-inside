import { checkKeys, type ExactKeys } from '../utils/options.js';
import { reconcilers, resolveWrite } from './confirmation.js';
import { observe } from '../utils/observe.js';
import { dispatchCall } from './arguments.js';
import { toolOutcomes } from './outcomes.js';
import { previewers, actionStart, consumeApproval, modelOutput } from './terminal.js';
import type { ToolContext } from '../types/tool.js';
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

// A protocol adapter can expose the same definitions without loading the agent.
// Every invocation parses arguments and uses the same action disclosure policy.
type CallOptions<C> = Omit<ToolContext<C>, 'toolCallId'> & {
  reauthorize?: () => Promise<void>;
  /** Trusted hosts atomically consume an exact approval and return its business key. */
  consumeApproval?: import('./preview.js').HostApproval;
  onInvalidArguments?: (fields: string[]) => void;
  /** Best-effort dispatch notification. Use authorization for admission decisions. */
  onActionStart?: () => void;
};

type DirectOptions<C> = Omit<CallOptions<C>, 'onInvalidArguments' | 'onActionStart'>;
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
    ? (
        input: Paged extends true ? PageInput<S> : Input<S>,
        options: InspectOptions<C>,
      ) => true extends Paged ? ReturnType<typeof pageToolResult<V>> : Promise<V>
    : T extends PortableAction<infer C, infer S, infer V, infer HasPreview>
      ? ((input: Input<S>, options: DirectOptions<C> & Match<T, P>) => Promise<Receipt<V>>) &
          (HasPreview extends true
            ? {
                preview(
                  input: Input<S>,
                  options: InspectOptions<C>,
                ): Promise<{ preview: Omit<ToolPreview, 'revision'>; hash: string }>;
              }
            : object)
      : object;
type WithoutPreview<T> = {
  [K in keyof T]: T[K] extends PortableAction<never, ToolInput, unknown, false> ? K : never;
}[keyof T];
/** Named application calls that can also be passed to chat and MCP. */
export type BoundTools<T extends PortableTools, P extends boolean = false> = {
  readonly [K in keyof T]: T[K] extends { execute: unknown }
    ? T[K]
    : T[K] &
        Direct<T[K], P> &
        Omit<ReturnType<typeof bindEntry<ToolServices<T>>>, 'preview' | 'execute'> & {
          execute<
            O extends CallOptions<ToolServices<T>> &
              (
                | Match<T[K], P>
                | (Match<T[K], false> & {
                    consumeApproval: NonNullable<CallOptions<ToolServices<T>>['consumeApproval']>;
                  })
              ),
          >(
            args: unknown,
            options: O & ExactKeys<O, CallOptions<ToolServices<T>> & { hash?: string }>,
          ): Promise<unknown>;
        };
};

/** Call tools by name or pass the same map to an agent or MCP server.
 * Set preview to require a matching hash on direct action calls only. */
export function bindTools<T extends Record<string, Pick<ToolOperation, typeof bind>>>(tools: T): BoundTools<T>;
export function bindTools<
  T extends Record<string, Pick<ToolOperation, typeof bind> & { execute?: never }>,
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

    async execute<O extends CallOptions<C>>(args: unknown, options: O & ExactKeys<O, CallOptions<C>>) {
      return invoke(args, options, 'adapter');
    },
  };
  const invoke = async (
    args: unknown,
    options: CallOptions<C> & { hash?: string },
    mode: 'direct' | 'adapter' | 'preview',
  ) => {
    checkKeys(
      options,
      [
        'context',
        'abortSignal',
        'progress',
        'reauthorize',
        ...(mode === 'preview' ? [] : ['consumeApproval']),
        ...(mode !== 'preview' && hasPreview ? ['hash'] : []),
        'onInvalidArguments',
        'onActionStart',
      ],
      'tool invocation',
    );
    if (!enabled(options.context)) throw new AccessRevoked();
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
      context: options.context,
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
          context: options.context,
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
  const direct = (args: unknown, options: CallOptions<C>) => invoke(args, options, 'direct');
  const target =
    kind === ToolKind.Proposal ? {} : Object.defineProperty(direct, 'name', { writable: true, enumerable: true });
  const result = Object.freeze(
    Object.assign(
      target,
      metadata,
      hasPreview
        ? {
            preview: (args: unknown, options: CallOptions<C>) => invoke(args, options, 'preview'),
          }
        : {},
    ),
  );
  boundSources.set(result, { name, source: entry });
  return result;
}
