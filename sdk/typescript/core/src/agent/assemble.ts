import { actionDefinition, chatTools, type ToolServices, type ToolOperation } from '../tools/registry.js';
import { memoryThreadStore, stateStore, type ThreadStore } from '../conversation/thread-store.js';
import type { ExecutionConfig } from '../types/approval.js';
import { executionFor } from './interrupt.js';
import { toolAvailability } from '../tools/access.js';

import { bindAgent } from './conversation.js';
import type { Runtime } from '../types/runtime.js';
import type { Agent } from '../types/agent.js';

type Catalog = Record<string, object>;
type PortableEntry<T extends Catalog> = Extract<T[keyof T], ToolOperation<never>>;
type Services<T extends Catalog> = [PortableEntry<T>] extends [never]
  ? object
  : ToolServices<Record<string, PortableEntry<T>>>;

type Entries<O> = O extends { tools: infer T extends Catalog } ? T : Record<never, never>;
export type ThreadContext<O> = Services<Entries<O>>;
/** Store conversation history, or enable approvals with a locked store and a contract version. */
export type ThreadStorage =
  | { storage?: ThreadStore; version?: undefined; ttlMs?: undefined }
  | ({ storage: Required<ThreadStore> } & ExecutionConfig);
type Action = { readonly [actionDefinition]: true };
type HasAction<T extends Catalog> = keyof T extends never
  ? false
  : ToolOperation<Services<T>> extends T[keyof T]
    ? true
    : [Extract<T[keyof T], Action>] extends [never]
      ? false
      : true;
export type StorageFor<O> = O & (HasAction<Entries<Required<O>>> extends false ? { version?: undefined } : unknown);
export type StorageMode<O> = O extends ExecutionConfig ? ExecutionConfig : undefined;
/** Infer required services and approval capabilities from the agent options. */
export type AgentOf<O> = Agent<ThreadContext<O>, StorageMode<O>>;

export function assembleAgent(
  tools: object | undefined,
  { storage: conversations, version, ttlMs }: ThreadStorage,
  connect: (entries?: Record<string, ToolOperation<object>>) => Runtime,
) {
  const entries = tools === undefined ? undefined : chatTools(tools as Record<string, ToolOperation<object>>);
  const availableTools = toolAvailability(entries ?? {});
  const runtime = connect(entries);
  let settings: ExecutionConfig | undefined;
  if (conversations !== undefined || version !== undefined || ttlMs !== undefined) {
    if (version !== undefined) settings = { version, ttlMs };
    if (
      typeof conversations?.load !== 'function' ||
      typeof conversations.save !== 'function' ||
      (conversations.withLock !== undefined && typeof conversations.withLock !== 'function')
    )
      throw new TypeError('Expected storage with load, save and optional withLock');
    if (version === undefined && ttlMs !== undefined) throw new TypeError('Approval TTL requires a version');
  }
  const store = stateStore(conversations ?? memoryThreadStore());
  const execution = executionFor(settings, runtime, store);
  return bindAgent(runtime, { store, execution, availableTools });
}
