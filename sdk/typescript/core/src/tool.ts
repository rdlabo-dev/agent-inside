import { z } from 'zod'

type Maybe<T> = T | Promise<T>
export type ToolContext<C> = { context: C }
export type Access<C> = object extends C ? [options?: ToolContext<C>] : [options: ToolContext<C>]

export type Read<C> = {
  readonly description: string
  readonly inputSchema: z.ZodObject
  readonly outputSchema: z.ZodType
  readonly enabled?: boolean | ((context: C) => boolean)
  allowed: (context: C) => boolean
  invoke: (input: unknown, context: C) => Promise<unknown>
}

type Terms = { revision: string; summary: string; changes: Record<string, unknown>; warnings?: string[] }
type Preview<I extends z.ZodObject, C> = (args: z.output<I>, options: ToolContext<C>) => Maybe<Terms>
type Write<C> = ToolContext<C> & { expectedVersion: string; idempotencyKey: string }
type Definition<I extends z.ZodObject, O extends z.ZodType, C> = {
  description: string
  inputSchema: I
  outputSchema: O
  enabled?: boolean | ((context: C) => boolean)
}
type Reader<I extends z.ZodObject, O extends z.ZodType, C> = Definition<I, O, C> & {
  execute: (input: z.output<I>, options: ToolContext<C>) => Maybe<z.input<O>>
}
type Writer<I extends z.ZodObject, O extends z.ZodType, C> = Definition<I, O, C> &
  ({ preview: Preview<I, C>; previewInChat?: never } | { previewInChat: Preview<I, C>; preview?: never }) & {
    execute: (input: z.output<I>, options: Write<C>) => Maybe<z.input<O> | { status: 'version_conflict' }>
    reconcile?: (
      options: ToolContext<C> & { idempotencyKey: string },
    ) => Maybe<'completed' | 'unknown' | 'not_executed'>
  }
// Internal capability. An action has no public invocation method.
export const handlers = Symbol('action handlers')
export type Action<C> = Omit<Read<C>, 'invoke'> & {
  readonly [handlers]: {
    inChat: boolean
    preview: (input: unknown, context: C) => Maybe<Terms>
    commit: (input: unknown, options: Write<C>) => Promise<'not_executed' | 'completed'>
    reconcile?: Writer<z.ZodObject, z.ZodType, C>['reconcile']
  }
}
export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Writer<I, O, C>,
): Action<C>
export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Reader<I, O, C>,
): Read<C> & ((input: z.input<I>, ...access: Access<C>) => Promise<z.output<O>>)
export function tool<I extends z.ZodObject, O extends z.ZodType, C extends object = object>(
  options: Reader<I, O, C> | Writer<I, O, C>,
): Read<C> | Action<C> {
  const { description, outputSchema, enabled } = options
  const writing = 'preview' in options || 'previewInChat' in options
  const keys = ['description', 'outputSchema', 'inputSchema', 'enabled', 'execute']
  if (writing) keys.push('preview', 'previewInChat', 'reconcile')
  if (Object.keys(options).some((key) => !keys.includes(key))) throw new TypeError('Unsupported tool option')
  const allowed = (context: C) =>
    enabled === undefined || (typeof enabled === 'function' ? enabled(context) : enabled) === true
  const inputSchema = options.inputSchema.strict()
  const fields = { description, inputSchema, outputSchema, enabled, allowed }
  function parse(input: unknown, context: C) {
    const args = inputSchema.parse(input) as z.output<I>
    if (!allowed(context)) throw new Error('Access denied')
    return args
  }
  if (writing) {
    const preview = options.previewInChat ?? options.preview
    if (typeof preview !== 'function' || ('preview' in options && 'previewInChat' in options))
      throw new TypeError('Expected one preview')
    const { execute, reconcile } = options
    const action: Action<C> = {
      ...fields,
      [handlers]: {
        inChat: 'previewInChat' in options,
        reconcile,
        preview: (input, context) => preview(parse(input, context), { context }),
        async commit(input, write) {
          const result = await execute(parse(input, write.context), write)
          if (
            result &&
            typeof result === 'object' &&
            'status' in result &&
            result.status === 'version_conflict'
          )
            return 'not_executed'
          outputSchema.parse(result)
          return 'completed'
        },
      },
    }
    Object.freeze(action[handlers])
    return Object.freeze(action)
  }
  const { execute } = options
  async function invoke(input: unknown, context: C) {
    const result = await execute(parse(input, context), { context })
    if (!allowed(context)) throw new Error('Access denied')
    return outputSchema.parse(result)
  }
  const call = (input: z.input<I>, ...[options]: Access<C>) => invoke(input, options?.context as C)
  return Object.freeze(Object.assign(call, fields, { invoke }))
}
