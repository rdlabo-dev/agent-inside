import { memoryStorage, type ThreadStorage } from '@agent-inside/core';
import type { DurableObjectStorage } from '@cloudflare/workers-types';

// Construct once per object. Route all calls for a scope to that same object.
export function durableStorage(store: DurableObjectStorage): ThreadStorage {
  return {
    withLock: memoryStorage().withLock,
    load: key => store.get<string>(key),
    save: (key, data) => store.put(key, data),
  };
}
