import { runtime } from '../runtime.js';
import type { Read, Tools, HasKnownAction, ActionOptions, ModelOptions, AgentOptions } from '../types.js';
import type { Chat, Direct } from './types.js';

/**
 * Supply tools and a version to propose changes without a model. Pass `{ name, args }` to `run`.
 * Set `approvalTimeoutMs` in the run options to change the 15-minute approval window.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ActionOptions<C, T> & { model?: never } & (T extends Record<string, Read<C>> ? never : unknown),
): Direct<C, T>;

/**
 * Chat with actions. Pass scoped storage on each call. Pass the displayed action ID to
 * `run({ approve: id })` or `run({ reject: id })`. Use `restore(threadId)` after a lost reply.
 * Set `approvalTimeoutMs` on `run` to change the 15-minute approval window.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ModelOptions & ActionOptions<C, T>,
): Chat<C, T>;

/**
 * Create a chat agent with a model and optional tools and reviewer.
 * Use `run(question)` for one turn, `run({threadId, question})` for conversation, or `handle(request)` for HTTP.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: AgentOptions<C, T> & (HasKnownAction<T> extends true ? never : unknown),
): Chat<C>;

export function createAgent<C extends object = object>(options: AgentOptions<C> | ActionOptions<C>) {
  const model = 'model' in options ? options.model : undefined;
  // Never silently discard a host's review provider or storage, including class members.
  if ('decide' in options || (model && 'decide' in model)) throw new TypeError('Use reviewer instead of decide');
  if ('storage' in options) throw new TypeError('Pass storage on each request');
  const { run, handle, restore, hasActions } = runtime(options);
  if (model === undefined && !hasActions) throw new TypeError('A model or action is required');
  if (options.version === undefined) return { run, handle };
  return { run, handle, restore };
}
