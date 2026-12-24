import { matchesVersion, keyValueStorage } from './thread.js';
import type { Thread, ThreadStorage } from './types.js';

/** Use a Durable Object's storage. Route every request for a scope to the same object. */
export function durableStorage(
  store: {
    get<T>(key: string): Promise<T | undefined>;
    transaction<T>(
      work: (tx: {
        get<T>(key: string): Promise<T | undefined>;
        put(key: string, value: unknown): Promise<void>;
      }) => Promise<T>,
    ): Promise<T>;
  },
  options: { prefix?: string } = {},
): ThreadStorage {
  return keyValueStorage(
    {
      load(id) {
        return store.get<Thread>(id);
      },
      save(id, next, version) {
        return store.transaction(async tx => {
          const row = await tx.get<{ version: number }>(id);
          if (!matchesVersion(row, version)) return false;
          await tx.put(id, next);
          return true;
        });
      },
    },
    options.prefix,
  );
}
