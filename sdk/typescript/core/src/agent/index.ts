import { runtime } from '../runtime.js';
import type { Read, Tools, HasKnownAction, ActionOptions, ModelOptions, AgentOptions } from '../types.js';
import type { Chat, Direct, ChatThread } from './types.js';

/**
 * Supply tools and a version to propose changes without a model. Pass `{ name, args }` to `run`.
 * Set `approvalTimeoutMs` in the run options to change the 15-minute approval window.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ActionOptions<C, T> & { model?: never } & (T extends Record<string, Read<C>> ? never : unknown),
): Direct<C, T>;

/**
 * Chat with actions. Supply storage here or on each call. Pass the displayed action ID to
 * `run({ approve: id })` or `run({ reject: id })`. Use `restore(threadId)` after a lost reply.
 * Set `approvalTimeoutMs` on `run` or `thread.run` to change the 15-minute approval window.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ModelOptions & ActionOptions<C, T>,
): Chat<C, ChatThread<C, T>>;

/**
 * Create a chat agent with a model and optional tools and reviewer.
 * Use `run(question)` for one turn, `thread().run(question)` for conversation, or `handle(request)` for HTTP.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: AgentOptions<C, T> & (HasKnownAction<T> extends true ? never : unknown),
): Chat<C>;

export function createAgent<C extends object = object>(options: AgentOptions<C> | ActionOptions<C>) {
  const model = 'model' in options ? options.model : undefined;
  if ('decide' in options || (model && 'decide' in model)) throw new TypeError('Use reviewer instead of decide');
  const { direct, thread, run, handle, restore, hasActions } = runtime(options);
  if (model === undefined) {
    if (!hasActions) throw new TypeError('A model or action is required');
    return {
      run: direct,
      restore,
      handle,
      thread({ id }: { id: string }) {
        const { restore, resume } = thread({ id });
        return { id, restore, resume };
      },
    };
  }
  if (hasActions) return { thread, run, handle, restore };
  return {
    run,
    handle,
    thread(options?: { id?: string }) {
      const { id, run } = thread(options);
      return { id, run };
    },
  };
}
