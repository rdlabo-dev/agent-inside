import { checkKeys } from '../utils/options.js';
import {
  bindEntry,
  type InspectArguments,
  type DirectOptions,
  type Options,
  type InspectOptions,
  type Input,
} from './call.js';
import type { ToolPreview } from './preview.js';
import type { ToolInput } from './input.js';
import {
  boundSources,
  type bind,
  type ToolOperation,
  type PortableAction,
  publicOutput,
  namedTools,
  bindTool,
  type Tools,
  type ToolServices,
} from './registry.js';

type Match<T, P extends boolean> =
  T extends PortableAction<never, ToolInput, unknown, true>
    ? true extends P
      ? { hash: string }
      : { hash?: string }
    : unknown;
type Receipt<V> =
  | { status: 'confirmation_required' | 'not_executed' | 'outcome_unknown' | 'preview_mismatch' }
  | { status: 'completed'; outputOmitted: true }
  | ([V] extends [never] ? { status: 'completed' } : { status: 'completed'; output: V });
type Direct<T, P extends boolean> =
  T extends PortableAction<infer C, infer S, infer V, infer HasPreview>
    ? (<O extends DirectOptions<C> & Match<T, P>>(
        input: Input<S>,
        ...options: Options<DirectOptions<C> & Match<T, P>, O>
      ) => Promise<Receipt<V>>) &
        (HasPreview extends true
          ? {
              preview<O extends InspectOptions<C>>(
                ...args: InspectArguments<S, C, O>
              ): Promise<{ preview: Omit<ToolPreview, 'revision'>; hash: string }>;
            }
          : object)
    : object;
type WithoutPreview<T> = {
  [K in keyof T]: T[K] extends PortableAction<never, ToolInput, unknown, false> ? K : never;
}[keyof T];
type BindableTool = Pick<ToolOperation, typeof bind>;
declare const boundTool: unique symbol;
type BoundCall<T extends Tools, K extends keyof T, P extends boolean> = T[K] extends { readonly [boundTool]: true }
  ? T[K]
  : T[K] & { readonly [boundTool]: true } & Direct<T[K], P> & ReturnType<typeof bindEntry<ToolServices<T>>>['bound'];

/** Named application calls that can also be passed to chat and MCP.
 * Each key keeps its original tool name. Call reads directly and use an action's preview when available.
 */
export type BoundTools<T extends Tools, P extends boolean = false> = {
  readonly [K in keyof T]: BoundCall<T, K, P>;
};

/** Call tools by name or pass the same map to an agent or MCP server.
 * Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only. */
export function bindTools<T extends Record<string, BindableTool>>(tools: T): BoundTools<T>;
export function bindTools<
  T extends Record<string, BindableTool & { readonly [boundTool]?: never }>,
  const P extends boolean = false,
>(tools: T, options?: { preview?: P & ([WithoutPreview<T>] extends [never] ? boolean : false) }): BoundTools<T, P>;
export function bindTools(tools: Tools, options: { preview?: boolean } = {}) {
  checkKeys(options, ['preview'], 'binding');
  const { preview = false } = options;
  if (typeof preview !== 'boolean') throw new TypeError('Expected a boolean preview setting');
  const entries = namedTools(tools).map(({ name, entry, value }) => {
    if (entry !== value && 'preview' in options) throw new TypeError('Tool already bound: ' + name);
    if (entry !== value) return [name, value];
    const { bound: result } = bindEntry(name, entry, preview, bindTool(name, entry, 'input'), entry[publicOutput]);
    boundSources.set(result, { name, source: entry });
    return [name, result];
  });
  return Object.freeze(Object.fromEntries(entries));
}
