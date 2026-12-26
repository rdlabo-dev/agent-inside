import { AgentError, runtime } from '../runtime.js';
import type { ToolServices, Tools, HasKnownAction, ActionOptions, ModelOptions, AgentOptions } from '../types.js';
import type { Chat } from './types.js';

// Export the same class by value so bundlers can drop the agent module on tool-only imports.
export default AgentError;

/**
 * Chat with actions. Pass scoped storage on each call. Pass the displayed action ID to
 * `agent.run({ actionId, action: 'approve', context, storage })` or set `action` to `'reject'`.
 * After a lost reply, call `agent.restore(threadId, { context, storage })` with fresh authorized context.
 * Set `approvalTimeoutMs` on `run` to change the 15-minute approval window.
 */
export function createAgent<T extends Tools<never>>(
  options: ModelOptions & ActionOptions<ToolServices<T>, T>,
): Chat<ToolServices<T>, T>;

/** Infer the caller context from all registered reads. */
export function createAgent<T extends Tools<never>>(
  options: AgentOptions<ToolServices<T>, T> & { tools: T } & (HasKnownAction<T> extends true ? never : unknown),
): Chat<ToolServices<T>>;

/** Use an explicit host context for a versioned agent. */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ModelOptions & ActionOptions<C, T>,
): Chat<C, T>;

/**
 * Create a chat agent with a model and optional tools and reviewer.
 * Use `restore(threadId, { storage })` to read saved messages and the latest result without executing tools.
 * Use `run(question)` for one turn, `run(question, { threadId, storage })` for conversation, or `handle(request)` for HTTP.
 */
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: AgentOptions<C, T> & (HasKnownAction<T> extends true ? never : unknown),
): Chat<C>;

export function createAgent<C extends object = object>(options: AgentOptions<C>) {
  const { model } = options;
  if (!model) throw new TypeError('A model is required');
  // Never silently discard a host's review provider or storage, including class members.
  if ('decide' in options || 'decide' in model) throw new TypeError('Use reviewer instead of decide');
  if ('storage' in options) throw new TypeError('Pass storage on each request');
  if ('maxSteps' in options) throw new TypeError('Set limits.maxSteps when creating the agent');
  const { run, stream, handle, restore } = runtime(options);
  return { run, stream, handle, restore };
}
