import { runtime } from '../runtime.js';
import type { Read, Tools, HasKnownAction, ActionOptions, ModelOptions, AgentOptions } from '../types.js';
import type { Chat, Direct, ChatThread } from './types.js';

/**
 * Supply tools, storage and a version to propose changes without a model. Pass `{ name, args }` to `run`.
 * Set `approvalTimeoutMs` in the run options to change the 15-minute approval window.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ActionOptions<C, T> & { model?: never } & (T extends Record<string, Read<C>> ? never : unknown),
): Direct<C, T>;

/**
 * Chat with actions by adding a model to the tools, storage and version.
 * Set `approvalTimeoutMs` on `run` or `thread.run` to change the 15-minute approval window.
 * Open `thread({ id })` and call `resume({ actionId, approved })` for a human decision or `restore()` for recovery.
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
  const { direct, thread, run, handle, hasActions } = runtime(options);
  if (model === undefined) {
    if (!hasActions) throw new TypeError('A model or action is required');
    return {
      run: direct,
      handle,
      thread({ id }: { id: string }) {
        const { restore, resume } = thread({ id });
        return { id, restore, resume };
      },
    };
  }
  if (hasActions) return { thread, run, handle };
  return {
    run,
    handle,
    thread(options?: { id?: string }) {
      const { id, run } = thread(options);
      return { id, run };
    },
  };
}
