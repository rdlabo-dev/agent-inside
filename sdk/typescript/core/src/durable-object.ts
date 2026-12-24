import { matchesVersion, storageKey } from './thread.js';
import type { ThreadStorage } from './types.js';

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
  const keyFor = storageKey(options.prefix);
  return {
    load(id) {
      return store.get<{ state: string; version: number }>(keyFor(id));
    },
    save(id, state, version) {
      return store.transaction(async tx => {
        const row = await tx.get<{ version: number }>(keyFor(id));
        if (!matchesVersion(row, version)) return false;
        await tx.put(keyFor(id), { state, version: version + 1 });
        return true;
      });
    },
  };
}
