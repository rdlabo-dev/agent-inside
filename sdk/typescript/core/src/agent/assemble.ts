import { actionDefinition, chatTools, type ToolServices, type ToolOperation, type Tools } from '../tools/registry.js';
import { stateStore } from '../conversation/thread-store.js';
import type { ExecutionConfig } from '../types/approval.js';
import { executionFor, executionKeys } from './interrupt.js';
import { resolveStorage, type AssistantStorage } from '../conversation/store.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import { toolAvailability } from '../tools/access.js';

import { bindAgent } from './conversation.js';
import type { Runtime } from '../types/runtime.js';
import type { StoredAgent } from '../types/agent.js';

type Catalog = Record<string, object>;
type PortableEntry<T extends Catalog> = Extract<T[keyof T], ToolOperation<never>>;
type Services<T extends Catalog> = [PortableEntry<T>] extends [never]
  ? object
  : ToolServices<Record<string, PortableEntry<T>>>;

type Entries<O> = O extends { tools: infer T extends Catalog } ? T : Record<never, never>;
type ThreadContext<O> = Services<Entries<O>>;
/** Conversation storage and optional attachment storage for an agent's threads. */
export type ThreadStorage = Pick<AssistantStorage, 'artifacts'> & {
  conversations: import('../conversation/thread-store.js').ThreadStore;
};
type LockedStorage = ThreadStorage & { conversations: Required<ThreadStorage['conversations']> };
type Action = { readonly [actionDefinition]: true };
// An index signature or a read/action union does not promise a concrete action.
// A successful attachment without checkpoints always requires one at runtime.
type ActionKeys<T> = {
  [K in keyof T]-?: K extends symbol
    ? never
    : Record<never, never> extends Pick<T, K>
      ? never
      : T[K] extends Action
        ? K
        : never;
}[keyof T];
type HasAction<T> = T extends Catalog
  ? Tools<Services<T>> extends T
    ? boolean
    : [ActionKeys<T>] extends [never]
      ? [Extract<T[keyof T], Action>] extends [never]
        ? false
        : boolean
      : true
  : false;
type Capabilities<O, E extends ExecutionConfig> =
  HasAction<Entries<O>> extends false
    ? E
    : E & {
        interrupts: 'checkpoints' extends keyof E ? HasAction<Entries<O>> : true;
      };
type ExecutionFor<O, E extends ExecutionConfig> = (keyof Entries<O> extends never ? never : unknown) &
  (E extends { checkpoints: true }
    ? Entries<O> extends Record<string, ToolOperation<never>>
      ? unknown
      : never
    : HasAction<Entries<O>> extends false
      ? never
      : unknown);
export type StorageSettings =
  (ThreadStorage & { [K in keyof ExecutionConfig]?: never }) | (LockedStorage & ExecutionConfig);
export type CheckStorage<O> = O extends { storage: infer S }
  ? {
      storage: S &
        StorageSettings &
        ExactKeys<S, StorageSettings> &
        ([S] extends [ExecutionConfig] ? ExecutionFor<O, S> : { version?: never });
    }
  : { storage?: never };
type Threads<O> = {
  /**
   * Attach a conversation store for authorized thread IDs.
   * @param storage - A thread store or a store with attachment storage.
   * @since 0.3.0
   */
  threads(storage: ThreadStorage): StoredAgent<ThreadContext<O>, undefined>;
  /**
   * Use a store with exclusive locking to support action approvals or checkpoint recovery.
   * @param storage - A store that locks the conversation during each turn.
   * @param execution - Versioning, approval and checkpoint settings for durable actions.
   * @since 0.3.0
   */
  threads<const E extends ExecutionConfig>(
    storage: LockedStorage,
    execution: E & ExactKeys<E, ExecutionConfig> & ExecutionFor<O, E>,
  ): StoredAgent<ThreadContext<O>, Capabilities<O, E>>;
};
type ModeFor<O> = O extends { storage: infer S extends ExecutionConfig } ? Capabilities<O, S> : undefined;
/**
 * Agent with the context requirements and thread capabilities inferred from its tool definitions.
 * An unbound agent can attach different stores with `threads`. A stored agent cannot rebind its store.
 * @example
 * ```ts
 * const agent = createAgent({ model, tools });
 * const history = agent.threads({ conversations });
 * const recovery = agent.threads({ conversations }, { version: 'v1', checkpoints: true });
 * ```
 */
export type AgentOf<O> = StoredAgent<ThreadContext<O>, ModeFor<O>> &
  (O extends { storage: unknown } ? unknown : Threads<O>);
export function assembleAgent(
  tools: object | undefined,
  storage: StorageSettings | undefined,
  connect: (entries?: Record<string, ToolOperation<object>>) => Runtime,
) {
  const entries = tools === undefined ? undefined : chatTools(tools as Record<string, ToolOperation<object>>);
  const availableTools = toolAvailability(entries ?? {});
  const runtime = connect(entries);
  const storageKeys = ['conversations', 'artifacts'];
  function threads(storage: ThreadStorage, execution?: ExecutionConfig) {
    checkKeys(storage, storageKeys, 'thread storage');
    const checked = resolveStorage(storage);
    if (!checked.conversations) throw new TypeError('Expected conversation storage');
    return attach(checked, execution);
  }
  function attach(storage?: AssistantStorage, execution?: ExecutionConfig) {
    const store = storage?.conversations && stateStore(storage.conversations);
    const services = executionFor(execution, runtime, store);
    return bindAgent(runtime, {
      storage,
      execution: services,
      availableTools,
    });
  }
  if (storage === undefined) return Object.assign(attach(), { threads });
  const keys = Object.keys(executionKeys);
  checkKeys(storage, [...storageKeys, ...keys], 'thread storage');
  const { conversations, artifacts, version, checkpoints, ttlMs } = storage;
  return threads(
    { conversations, artifacts },
    keys.some(key => key in storage) ? { version: version!, checkpoints, ttlMs } : undefined,
  );
}
