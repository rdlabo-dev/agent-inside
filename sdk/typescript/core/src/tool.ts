import { observe } from './log.js';
import type { Logger, ObjectSchema, Schema, Input, Output } from './types.js';
import { CheckedInput, validate } from './schema.js';
import { handlers } from './handlers.js';
import type { Access, Read, Reader, Writer, Action } from './types.js';

/**
 * Require SDK approval. The handler receives a revision and action ID and cannot be called directly.
 */
export function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(
  options: Writer<I, O, C, false>,
): Action<C, I>;

/**
 * Define a change with a stable id. Direct calls execute immediately. Use agent.run for approval.
 * Use preview for human confirmation. Register a read for estimates.
 * Check the revision in `execute` and deduplicate writes by actionId.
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
  options: Reader<I, O, C> | Writer<I, O, C> | Writer<I, O, C, false>,
): Read<C> | Action<C> {
  const { id, description, outputSchema, enabled, execute, direct } = options;
  // A class method or non-enumerable preview hook also identifies a former action.
  if ('previewInChat' in options) throw new TypeError('Replace previewInChat with preview and a separate read');
  const writing = 'preview' in options;
  if ((writing || id !== undefined) && (typeof id !== 'string' || !id.trim() || id !== id.trim()))
    throw new TypeError('Expected a tool id');
  const keys = ['id', 'description', 'outputSchema', 'inputSchema', 'enabled', 'execute'];
  if (writing) keys.push('preview', 'direct');
  if ('direct' in options && typeof options.direct !== 'boolean')
    throw new TypeError('Expected a boolean direct option');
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

  async function run(args: Output<I>, context: C, signal?: AbortSignal) {
    if (direct === false) throw new TypeError('Use agent.run for approval');
    authorize(context);
    signal?.throwIfAborted();
    const result = await execute(args, { context, signal });
    authorize(context);
    if (writing && conflict(result)) return { status: 'not_executed' as const };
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
        async prepare(input, context, signal) {
          const args = snapshot(await parse(input));
          authorize(context);
          signal?.throwIfAborted();
          const terms = await preview(structuredClone(args), { context, signal });
          return {
            terms,
            async commit(write) {
              authorize(write.context);
              // Reject an unknown host field before a JS handler can commit with a missing revision.
              const result = await execute(
                args,
                new Proxy(write, {
                  get(target, key) {
                    if (typeof key === 'string' && key !== 'signal' && !Reflect.has(target, key))
                      throw new TypeError('Unknown action context field: ' + key);
                    return Reflect.get(target, key);
                  },
                }),
              );
              if (conflict(result)) return { status: 'not_executed' };
              return { status: 'completed', result: await validate(outputSchema, result) };
            },
          };
        },
      },
    };
    Object.freeze(action[handlers]);
    if (direct === false) return Object.freeze(action);
    async function call(input: unknown, options: { context?: C; logger?: Logger; signal?: AbortSignal } = {}) {
      if (
        'preview' in options ||
        'hash' in options ||
        Reflect.ownKeys(options).some(key => key !== 'context' && key !== 'logger' && key !== 'signal')
      )
        throw new TypeError('Unknown direct action option');
      const context = options.context as C;
      return observe(options.logger, 'execute', action.id, async () => {
        options.signal?.throwIfAborted();
        authorize(context);
        return run(await validate(inputSchema, input), context, options.signal);
      });
    }
    return Object.freeze(Object.assign(call, action));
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
  return Object.freeze(Object.assign(call, fields, { invoke }));
}

function conflict(result: unknown) {
  return !!result && typeof result === 'object' && 'status' in result && result.status === 'version_conflict';
}

// The thread stores the original JSON. Copy validated values for this invocation
// without invoking accessors, dropping class state or sharing mutable dates.
function snapshot<T>(input: T): T {
  const active = new Set<object>();
  function copy(value: unknown): unknown {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      return value;
    if (!value || typeof value !== 'object' || active.has(value)) throw new TypeError('Expected JSON input');
    const proto = Object.getPrototypeOf(value);
    const keys = Reflect.ownKeys(value);
    if (proto === Date.prototype && !keys.length) {
      const time = Date.prototype.getTime.call(value);
      if (Number.isFinite(time)) return new Date(time);
    }
    active.add(value);
    const field = (key: string) => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (!d?.enumerable || !('value' in d)) throw new TypeError('Expected JSON input');
      return d.value;
    };
    let result;
    if (Array.isArray(value) && proto === Array.prototype && keys.length === value.length + 1) {
      result = Array.from({ length: value.length }, (_, i) => copy(field(String(i))));
    } else if ((proto === Object.prototype || proto === null) && keys.length === Object.keys(value).length) {
      const entries = Object.keys(value)
        .sort()
        .flatMap(key => {
          const item = field(key);
          return item === undefined ? [] : [[key, copy(item)]];
        });
      result = Object.fromEntries(entries);
    } else throw new TypeError('Expected JSON input');
    active.delete(value);
    return result;
  }
  return copy(input) as T;
}
