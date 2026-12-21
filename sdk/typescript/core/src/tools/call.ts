import { checkKeys, type ExactKeys } from '../utils/options.js';
import { reconcilers, resolveWrite } from './confirmation.js';
import { observe } from '../utils/observe.js';
import { dispatchCall } from './arguments.js';
import { toolOutcomes } from './outcomes.js';
import { previewers, actionStart, consumeApproval, modelOutput } from './terminal.js';
import { attachAdapter, type AdapterOptions, type InvocationOptions } from './adapter.js';
import { AccessRevoked, available } from './contract.js';
import { ToolKind, type bindOperation } from './define.js';
import { availabilityOf } from './access.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { pageToolResult } from './result-page.js';
import type { emptyInput, ToolInput } from './input.js';
import { expectedHash, PreviewMismatch, type ToolPreview } from './preview.js';
type CallOptions<C> = AdapterOptions<C, ToolPreview>;
export type DirectOptions<C> = InvocationOptions<ToolPreview> &
  (Record<never, never> extends C ? { context?: C } : { context: C });
export type Options<Shape, O extends Shape> = object extends Shape
  ? [options?: O & ExactKeys<O, Shape>]
  : [options: O & ExactKeys<O, Shape>];
export type InspectOptions<C> = Omit<DirectOptions<C>, 'consumeApproval'>;
export type Input<S extends ToolInput> = StandardSchemaV1.InferInput<S>;
type PageInput<S extends ToolInput> = (Input<S> extends Record<string, never> ? object : Input<S>) & {
  cursor?: string | null;
};
export const implicitInputs = new WeakSet<object>();
export type InspectArguments<S extends ToolInput, C, O extends InspectOptions<C>, I = Input<S>> =
  | [input: I, ...options: Options<InspectOptions<C>, O>]
  | ([S] extends [typeof emptyInput] ? (object extends InspectOptions<C> ? [] : never) : never);
export type ReadCall<C, V, S extends ToolInput, Paged extends boolean> = {
  call<O extends InspectOptions<C>>(
    ...args: InspectArguments<S, C, O, Paged extends true ? PageInput<S> : Input<S>>
  ): Paged extends true ? ReturnType<typeof pageToolResult<V>> : Promise<V>;
}['call'];
export function bindEntry<C extends object>(
  name: string,
  entry: { readonly title?: string },
  requirePreview: boolean,
  operation: ReturnType<typeof bindOperation> | undefined,
  output?: () => Record<string, unknown> | undefined,
) {
  if (!operation) throw new TypeError('Use a portable tool defined with tool()');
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
    outputSchema: output?.(),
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
        const receipt = await reconcile({
          idempotencyKey: dispatchedKey,
          context: services,
          abortSignal,
        });
        const { state: resolution } = resolveWrite(receipt);
        if (resolution === 'conflict') throw error;
        return resolution === 'completed' ? { status: 'completed', outputOmitted: true } : { status: 'not_executed' };
      } catch (lookupError) {
        if (mode === 'direct') return { status: 'outcome_unknown' };
        throw lookupError;
      }
    }
  };
  const implicit = implicitInputs.has(operation);
  type Params = [input?: unknown, options?: Partial<CallOptions<C>>];
  const direct = (...args: Params) =>
    invoke(
      !args.length && implicit && kind === ToolKind.Read ? {} : args[0],
      args[1] === undefined ? {} : args[1],
      'direct',
    );
  const target =
    kind === ToolKind.Proposal ? {} : Object.defineProperty(direct, 'name', { writable: true, enumerable: true });
  const result: typeof metadata = Object.assign(
    target,
    metadata,
    hasPreview
      ? {
          preview: (...args: Params) =>
            invoke(!args.length && implicit ? {} : args[0], args[1] === undefined ? {} : args[1], 'preview'),
        }
      : {},
  );
  attachAdapter<C, ToolPreview>(result, (args, options) => invoke(args, options, 'adapter'));

  return { bound: Object.freeze(result), direct };
}
