import { actionDefinition, chatTools, type ToolServices, type ToolOperation, type Tools } from '../tools/registry.js';
import { memoryThreadStore, stateStore, type ThreadStore } from '../conversation/thread-store.js';
import type { ExecutionConfig } from '../types/approval.js';
import { executionFor } from './interrupt.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import { toolAvailability } from '../tools/access.js';

import { bindAgent } from './conversation.js';
import type { Runtime } from '../types/runtime.js';
import type { StoredAgent, Agent } from '../types/agent.js';

type Catalog = Record<string, object>;
type PortableEntry<T extends Catalog> = Extract<T[keyof T], ToolOperation<never>>;
type Services<T extends Catalog> = [PortableEntry<T>] extends [never]
  ? object
  : ToolServices<Record<string, PortableEntry<T>>>;

type Entries<O> = O extends { tools: infer T extends Catalog } ? T : Record<never, never>;
type ThreadContext<O> = Services<Entries<O>>;
/** Conversation storage for an agent's threads. */
export type ThreadStorage = {
  conversations: ThreadStore;
};
type LockedStorage = ThreadStorage & { conversations: Required<ThreadStorage['conversations']> };
type Action = { readonly [actionDefinition]: true };
type HasAction<T extends Catalog> = keyof T extends never
  ? false
  : Tools<Services<T>> extends T
    ? true
    : [Extract<T[keyof T], Action>] extends [never]
      ? false
      : true;
type Threads<O> = {
  /**
   * Attach a conversation store for authorized thread IDs.
   * @param storage - A thread store.
   * @since 0.3.0
   */
  threads(storage: ThreadStorage): StoredAgent<ThreadContext<O>, undefined>;
  /**
   * Use a store with exclusive locking to support action approvals.
   * @param storage - A store that locks the conversation during each turn.
   * @param execution - Versioning and approval settings for durable actions.
   * @since 0.3.0
   */
  threads<const E extends ExecutionConfig>(
    storage: LockedStorage,
    execution: E & ExactKeys<E, ExecutionConfig> & (HasAction<Entries<O>> extends false ? never : unknown),
  ): StoredAgent<ThreadContext<O>, E>;
};
/**
 * Agent with the context requirements and thread capabilities inferred from its tool definitions.
 * @interface
 */
export type AgentOf<O> = Agent<ThreadContext<O>> & Threads<O>;
export function assembleAgent<O>(
  tools: object | undefined,
  connect: (entries?: Record<string, ToolOperation<object>>) => Runtime,
): AgentOf<O> {
  const entries = tools === undefined ? undefined : chatTools(tools as Record<string, ToolOperation<object>>);
  const availableTools = toolAvailability(entries ?? {});
  const runtime = connect(entries);
  function threads(storage: ThreadStorage, execution?: ExecutionConfig) {
    checkKeys(storage, ['conversations'], 'thread storage');
    const { conversations } = storage;
    if (
      typeof conversations?.load !== 'function' ||
      typeof conversations.save !== 'function' ||
      (conversations.withLock !== undefined && typeof conversations.withLock !== 'function')
    )
      throw new TypeError('Expected storage.conversations with load, save and optional withLock');
    return attach(conversations, execution);
  }
  function attach(conversations: ThreadStore = memoryThreadStore(), execution?: ExecutionConfig) {
    const store = stateStore(conversations);
    return bindAgent(runtime, { store, execution: executionFor(execution, runtime, store), availableTools });
  }
  return Object.assign(attach(), { threads }) as unknown as AgentOf<O>;
}
