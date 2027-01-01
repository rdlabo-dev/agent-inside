import { accessKeys, decisionInput, previewOption, checkOptions } from './options.js';
import { observe } from './log.js';
import type {
  Logger,
  ThreadStorage,
  RunAccess,
  Store,
  DecisionInput,
  ObjectSchema,
  Schema,
  Input,
  Output,
} from './types.js';
import { CheckedInput, snapshot, toolInput, validate } from './schema.js';
import { handlers } from './handlers.js';
import type { Access, Read, Reader, Writer, Action } from './types.js';

/** Throw before writing when the approved revision is stale. Managed actions report not_executed. */
export class VersionConflictError extends Error {
  override name = 'VersionConflictError';
}

const standaloneKeys = [...accessKeys, 'version', 'logger'];

/**
 * Preview changes by default. Pass scoped storage and approve or reject the displayed action ID.
 * For decisions, pass `{ actionId, action: 'approve', context, storage }` or set `action` to `'reject'`.
 * Only pass preview: false when the host authorizes immediate execution.
 */
export function tool<
  I extends ObjectSchema,
  O extends Schema,
  C extends object = object,
  Changes extends Record<string, unknown> = Record<string, unknown>,
>(options: Writer<I, O, C, Changes>): Action<C, I, O, Changes>;

/**
 * Wrap a lookup as a callable function. Supply a description, inputSchema, outputSchema and execute.
 * Both direct and model calls validate the input and output schemas. Set `enabled` explicitly for MCP.
 */
export function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(
  options: Reader<I, O, C>,
): Omit<Read<C>, 'inputSchema' | 'outputSchema'> & { readonly inputSchema: I; readonly outputSchema: O } & ((
    input: Input<I>,
    ...access: Access<C>
  ) => Promise<Output<O>>);

export function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(
  options: Reader<I, O, C> | Writer<I, O, C>,
): Read<C> | Action<C> {
  const { id, description, enabled, outputSchema, execute } = options;
  // A class method or non-enumerable preview hook also identifies a former action.
  if ('previewInChat' in options) throw new TypeError('Replace previewInChat with preview and a separate read');
  const writing = 'preview' in options;
  if ((writing || id !== undefined) && (typeof id !== 'string' || !id.trim() || id !== id.trim()))
    throw new TypeError('Expected a tool id');
  if ('reconcile' in options) throw new TypeError('Remove reconcile and verify uncertain writes in the app');
  if ('direct' in options) throw new TypeError('Unsupported tool option');
  checkOptions(options, ['id', 'description', 'enabled', 'inputSchema', 'outputSchema', 'preview', 'execute']);
  const allowed = (context: C) =>
    enabled === undefined || (typeof enabled === 'function' ? enabled(context) : enabled) === true;
  const schema = options.inputSchema;
  if (typeof schema?.['~standard']?.validate !== 'function') throw new TypeError('Expected an inputSchema');
  const inputSchema = toolInput(schema);
  if (typeof outputSchema?.['~standard']?.validate !== 'function') throw new TypeError('Expected an outputSchema');
  const fields = { id, description, enabled, inputSchema, outputSchema };
  function parse(input: unknown) {
    return input instanceof CheckedInput && input.schema === inputSchema
      ? (input.value as Output<I>)
      : validate(inputSchema, input);
  }

  function authorize(context: C) {
    if (!allowed(context)) throw new Error('Access denied');
  }

  async function run(args: Output<I>, context: C, signal?: AbortSignal) {
    authorize(context);
    signal?.throwIfAborted();
    const result = await execute(args, { context, signal });
    authorize(context);
    const output = await validate(outputSchema, result);
    authorize(context);
    return output;
  }
  if (writing) {
    const preview = options.preview;
    if (typeof preview !== 'function') throw new TypeError('Expected one preview');
    const action: Action<C> = {
      ...fields,
      id: id!,
      [handlers]: {
        allowed,
        managed,
        async prepare(input, context, signal, show = true) {
          const args = snapshot(await parse(input));
          authorize(context);
          signal?.throwIfAborted();
          const terms = show ? await preview(structuredClone(args), { context, signal }) : undefined;
          return {
            terms,
            async commit(write) {
              authorize(write.context);
              if (signal?.aborted) return { status: 'not_executed' };
              // Reject an unknown host field before a JS handler can commit with a missing revision.
              const options = new Proxy(write, {
                get(target, key) {
                  if (
                    typeof key === 'string' &&
                    key !== 'signal' &&
                    key !== 'revision' &&
                    key !== 'actionId' &&
                    !Reflect.has(target, key)
                  )
                    throw new TypeError('Unknown action context field: ' + key);
                  return Reflect.get(target, key);
                },
              });
              let result;
              try {
                result = await execute(args, options);
              } catch (error) {
                if (error instanceof VersionConflictError) return { status: 'not_executed' };
                throw error;
              }
              return { status: 'completed', result: await validate(outputSchema, result) };
            },
          };
        },
      },
    };
    Object.freeze(action[handlers]);
    async function call(
      input: unknown,
      options: {
        context?: C;
        logger?: Logger;
        signal?: AbortSignal;
        storage?: ThreadStorage;
        preview?: boolean;
        version?: string;
        approvalTimeoutMs?: number;
      } = {},
    ) {
      if (arguments.length === 1 && input && typeof input === 'object' && ('actionId' in input || 'action' in input)) {
        const decision = input as DecisionInput & Store & { version?: string; context?: C; logger?: Logger };
        return managed(decision.version, decision.logger).decide(decision);
      }
      if ('hash' in options) throw new TypeError('Unknown action option');
      checkOptions(options, ['context', 'logger', 'signal', 'storage', 'preview', 'version', 'approvalTimeoutMs']);
      const { storage, signal, logger, version, approvalTimeoutMs } = options;
      const context = options.context as C;
      const show = previewOption(options);
      authorize(context);
      if (show) {
        if (!storage) throw new TypeError('A preview needs storage');
        return managed(version, logger).propose(input, {
          context,
          storage,
          signal,
          preview: true,
          approvalTimeoutMs,
        });
      }
      if (version !== undefined || approvalTimeoutMs !== undefined)
        throw new TypeError('Unexpected immediate action option');
      return observe(logger, 'execute', action.id, async () => {
        signal?.throwIfAborted();
        authorize(context);
        return run(await validate(inputSchema, input), context, signal);
      });
    }

    async function standalone(version = action.id, logger?: Logger) {
      const { runtime } = await import('./runtime.js');
      return runtime<C>({ tools: { [action.id]: action }, version, logger });
    }

    // Keep one runtime for MCP's proposal and decision. Capture inputs before the first await.
    function managed(
      version?: string,
      logger?: Logger,
    ): Pick<Awaited<ReturnType<typeof standalone>>, 'propose' | 'decide'> {
      let instance: ReturnType<typeof standalone> | undefined;
      function load() {
        return (instance ??= standalone(version, logger));
      }
      return {
        async propose(input, options) {
          const args = structuredClone(input);
          return (await load()).propose(args, options);
        },
        async decide(input) {
          const choice = decisionInput(input, standaloneKeys);
          return (await load()).decide(choice);
        },
      };
    }

    async function restore(threadId: string, ...options: RunAccess<C, Store & { version?: string; logger?: Logger }>) {
      checkOptions(options[0], standaloneKeys);
      const { version, logger, context, storage } = options[0] ?? {};
      return (await standalone(version, logger)).restore(threadId, { context: context as C, storage });
    }
    return Object.freeze(Object.assign(call, action, { restore }));
  }
  async function invoke(input: unknown, context: C, name?: string, logger?: Logger, signal?: AbortSignal) {
    return observe(logger, 'read', name ?? id, async () => {
      signal?.throwIfAborted();
      const output = await run(await parse(input), context, signal);
      signal?.throwIfAborted();
      return output;
    });
  }
  const call = (input: Input<I>, ...[options]: Access<C>) =>
    invoke(input, options?.context as C, id, options?.logger, options?.signal);
  return Object.freeze(Object.assign(call, fields, { [handlers]: Object.freeze({ allowed, invoke }) }));
}
