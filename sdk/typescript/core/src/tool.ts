import { z } from 'zod';
import { handlers } from './handlers.js';
import type { Access, Read, Reader, Writer, Action } from './types.js';

export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Writer<I, O, C>,
): Action<C, I>;

export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Reader<I, O, C>,
): Read<C> & ((input: z.input<I>, ...access: Access<C>) => Promise<z.output<O>>);

export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Reader<I, O, C> | Writer<I, O, C>,
): Read<C> | Action<C> {
  const { description, outputSchema, enabled } = options;
  const writing = 'preview' in options || 'previewInChat' in options;
  const keys = ['description', 'outputSchema', 'inputSchema', 'enabled', 'execute'];
  if (writing) keys.push('preview', 'previewInChat', 'reconcile');
  if (Object.keys(options).some(key => !keys.includes(key))) throw new TypeError('Unsupported tool option');
  const allowed = (context: C) =>
    enabled === undefined || (typeof enabled === 'function' ? enabled(context) : enabled) === true;
  const inputSchema = options.inputSchema.strict();
  if (typeof outputSchema?.parse !== 'function') throw new TypeError('Expected an outputSchema');
  const fields = { description, inputSchema, outputSchema, enabled, allowed };
  function parse(input: unknown, context: C) {
    const args = inputSchema.parse(input) as z.output<I>;
    if (!allowed(context)) throw new Error('Access denied');
    return args;
  }
  if (writing) {
    const preview = options.previewInChat ?? options.preview;
    if (typeof preview !== 'function' || ('preview' in options && 'previewInChat' in options))
      throw new TypeError('Expected one preview');
    const { execute, reconcile } = options;
    if (typeof reconcile !== 'function') throw new TypeError('Actions need receipt lookup');
    const completed = (value: unknown) => ({ status: 'completed' as const, result: outputSchema.parse(value) });
    const action: Action<C> = {
      ...fields,
      [handlers]: {
        inChat: 'previewInChat' in options,
        async reconcile(options) {
          const receipt = await reconcile(options);
          if (typeof receipt === 'string') return { status: receipt };
          if (receipt.status === 'completed' && receipt.text !== undefined) return completed(receipt);
          return { status: receipt.status };
        },
        async prepare(input, context) {
          const args = structuredClone(parse(input, context));
          const terms = await preview(structuredClone(args), { context });
          return {
            terms,
            async commit(write) {
              if (!allowed(write.context)) throw new Error('Access denied');
              // An old JS callback must not silently drop the approved revision.
              Object.defineProperty(write, 'expectedVersion', {
                get() {
                  throw new TypeError('Use revision instead of expectedVersion');
                },
              });
              const result = await execute(args, write);
              if (result && typeof result === 'object' && 'status' in result && result.status === 'version_conflict')
                return { status: 'not_executed' };
              return completed(result);
            },
          };
        },
      },
    };
    Object.freeze(action[handlers]);
    return Object.freeze(action);
  }
  const { execute } = options;
  async function invoke(input: unknown, context: C) {
    const result = await execute(parse(input, context), { context });
    if (!allowed(context)) throw new Error('Access denied');
    return outputSchema.parse(result);
  }
  const call = (input: z.input<I>, ...[options]: Access<C>) => invoke(input, options?.context as C);
  return Object.freeze(Object.assign(call, fields, { invoke }));
}
