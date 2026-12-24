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
  { prefix = 'agent-inside' }: { prefix?: string } = {},
): ThreadStorage {
  function key(id: string) {
    return prefix ? prefix + ':' + id : id;
  }
  return {
    load(id) {
      return store.get<{ state: string; version: number }>(key(id));
    },
    save(id, state, version) {
      return store.transaction(async tx => {
        const row = await tx.get<{ version: number }>(key(id));
        if ((row?.version ?? 0) !== version) return false;
        await tx.put(key(id), { state, version: version + 1 });
        return true;
      });
    },
  };
}
