import { runtime } from '../runtime.js';
import type { Read, Tools, HasKnownAction, ActionOptions, ModelOptions, AgentOptions } from '../types.js';
import type { Chat, Direct, ChatThread } from './types.js';

export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ActionOptions<C, T> & { model?: never } & (T extends Record<string, Read<C>> ? never : unknown),
): Direct<C, T>;

export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ModelOptions & ActionOptions<C, T>,
): Chat<C, ChatThread<C, T>>;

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
