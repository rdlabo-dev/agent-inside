import { memoryLock } from './thread.js';
import type { ThreadStorage } from './types.js';

// Multiple wrappers for the same object storage must share one per-key queue.
const locks = new WeakMap<object, ThreadStorage['withLock']>();

/** Store threads inside a Cloudflare Durable Object. Create once per object and route all calls for a scope to that same object. */
export function durableStorage(
  store: { get<T>(key: string): Promise<T | undefined>; put(key: string, value: string): Promise<void> },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  let withLock = locks.get(store);
  if (!withLock) {
    withLock = memoryLock();
    locks.set(store, withLock);
  }
  return {
    ...(options.prefix === undefined ? {} : { prefix: options.prefix }),
    withLock,
    load: key => store.get<string>(key),
    save: (key, data) => store.put(key, data),
  };
}
