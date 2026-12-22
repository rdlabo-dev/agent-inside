import { observe } from './log.js';
import type { Logger, ObjectSchema, Schema, Input, Output } from './types.js';
import { CheckedInput, validate } from './schema.js';
import { handlers } from './handlers.js';
import type { Access, Read, Reader, Writer, Action } from './types.js';

/**
 * Define a change with a stable id. Direct calls execute immediately. Use agent.run for approval.
 * Use `preview` for human confirmation only, or `previewInChat` when the model may see an estimate.
 * Check the revision in `execute` and reconcile uncertain writes by actionId using `reconcile`.
 */
export function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(
  options: Writer<I, O, C>,
): Action<C, I, O>;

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
  const { id, description, outputSchema, enabled, execute } = options;
  const writing = 'preview' in options || 'previewInChat' in options;
  if ((writing || id !== undefined) && (typeof id !== 'string' || !id.trim() || id !== id.trim()))
    throw new TypeError('Expected a tool id');
  const keys = ['id', 'description', 'outputSchema', 'inputSchema', 'enabled', 'execute'];
  if (writing) keys.push('preview', 'previewInChat', 'reconcile');
  if (Object.keys(options).some(key => !keys.includes(key))) throw new TypeError('Unsupported tool option');
  const allowed = (context: C) =>
    enabled === undefined || (typeof enabled === 'function' ? enabled(context) : enabled) === true;
  const schema = options.inputSchema;
  if (typeof schema?.['~standard']?.validate !== 'function') throw new TypeError('Expected an inputSchema');
  // Preserve strict argument checking for Zod objects, which otherwise strip unknown keys.
  const inputSchema: I =
    schema['~standard'].vendor === 'zod' && 'strict' in schema && typeof schema.strict === 'function'
      ? schema.strict()
      : schema;
  if (typeof outputSchema?.['~standard']?.validate !== 'function') throw new TypeError('Expected an outputSchema');
  const fields = { id, description, inputSchema, outputSchema, enabled, allowed };
  function parse(input: unknown) {
    return input instanceof CheckedInput && input.schema === inputSchema
      ? (input.value as Output<I>)
      : validate(inputSchema, input);
  }

  function authorize(context: C) {
    if (!allowed(context)) throw new Error('Access denied');
  }

  async function run(args: Output<I>, context: C) {
    authorize(context);
    const result = await execute(args, { context });
    authorize(context);
    if (writing && conflict(result)) return { status: 'not_executed' as const };
    const output = await validate(outputSchema, result);
    authorize(context);
    return output;
  }
  if (writing) {
    const preview = options.previewInChat ?? options.preview;
    if (typeof preview !== 'function' || ('preview' in options && 'previewInChat' in options))
      throw new TypeError('Expected one preview');
    const { reconcile } = options;
    if (reconcile !== undefined && typeof reconcile !== 'function') throw new TypeError('Actions need receipt lookup');
    const completed = async (value: unknown) => ({
      status: 'completed' as const,
      result: await validate(outputSchema, value),
    });
    const action: Action<C> = {
      ...fields,
      id: id!,
      [handlers]: {
        recoverable: !!reconcile,
        inChat: 'previewInChat' in options,
        async reconcile(options) {
          const receipt = await reconcile!(options);
          if (typeof receipt === 'string') return { status: receipt };
          if (receipt.status === 'completed' && receipt.text !== undefined) return completed(receipt);
          return { status: receipt.status };
        },
        async prepare(input, context) {
          const args = snapshot(await parse(input));
          authorize(context);
          const terms = await preview(structuredClone(args), { context });
          return {
            terms,
            async commit(write) {
              authorize(write.context);
              // An old JS callback must not silently drop the approved revision.
              Object.defineProperty(write, 'expectedVersion', {
                get() {
                  throw new TypeError('Use revision instead of expectedVersion');
                },
              });
              const result = await execute(args, write);
              if (conflict(result)) return { status: 'not_executed' };
              return completed(result);
            },
          };
        },
      },
    };
    Object.freeze(action[handlers]);
    async function call(input: unknown, options: { context?: C } = {}) {
      if ('preview' in options || 'hash' in options)
        throw new TypeError('Direct actions no longer accept preview or hash. Use agent.run for approval.');
      const context = options.context as C;
      authorize(context);
      return run(await validate(inputSchema, input), context);
    }
    return Object.freeze(Object.assign(call, action));
  }
  async function invoke(input: unknown, context: C, name?: string, logger?: Logger) {
    if (logger && name !== undefined)
      return observe(logger, 'read', name, async () => run(await parse(input), context));
    return run(await parse(input), context);
  }
  const call = (input: Input<I>, ...[options]: Access<C>) => invoke(input, options?.context as C);
  return Object.freeze(Object.assign(call, fields, { invoke }));
}

function conflict(result: unknown) {
  return !!result && typeof result === 'object' && 'status' in result && result.status === 'version_conflict';
}

// Capture validated JSON without losing class state or non-enumerable fields.
function snapshot<T>(input: T): T {
  const json = JSON.stringify([input], function (key, value) {
    const original = this[key];
    // Optional object fields are absent on the wire. Array holes would become null.
    if (original === undefined && !Array.isArray(this)) return undefined;
    if (
      original !== value ||
      (typeof value === 'number' && !Number.isFinite(value)) ||
      ['undefined', 'function', 'symbol'].includes(typeof value)
    )
      throw new TypeError('Expected JSON input');
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1)
        throw new TypeError('Expected JSON input');
      return value;
    }
    if (Reflect.ownKeys(value).length !== Object.keys(value).length) throw new TypeError('Expected JSON input');
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
      throw new TypeError('Expected JSON input');
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(k => [k, value[k]]),
    );
  });
  return JSON.parse(json)[0];
}
