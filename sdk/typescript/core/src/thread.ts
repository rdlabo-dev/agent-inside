import type { KeyValueClient, ThreadStorage } from './types.js';

export function conversation(id?: string) {
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const threadId = id ?? crypto.randomUUID();
  let fresh = id === undefined;
  async function locked<T>(
    storage: ThreadStorage | undefined,
    work: (saved: unknown, fresh: boolean, save: (value: unknown) => Promise<void>) => Promise<T>,
  ) {
    if (!storage) throw new TypeError('A saved thread needs storage');
    const { prefix = 'agent-inside' } = storage;
    if (typeof prefix !== 'string') throw new TypeError('Expected a string storage prefix');
    const key = prefix ? prefix + ':' + threadId : threadId;
    return storage.withLock(key, async () => {
      const data = await storage.load(key);
      return work(data === undefined ? null : JSON.parse(data), fresh, async row => {
        await storage.save(key, JSON.stringify(row));
        fresh = false;
      });
    });
  }
  return {
    id: threadId,
    locked,
    get saved() {
      return !fresh;
    },
  };
}

/** Create an independent in-memory store for one authorized scope in a single process. Reuse it across calls. */
export function memoryStorage(): ThreadStorage {
  const rows = new Map<string, string>();
  const queues = new Map<string, Promise<void>>();
  return {
    async withLock(id, work) {
      const job = (queues.get(id) ?? Promise.resolve()).then(work);
      // A failed turn must not reject the next turn.
      const tail = job.then(
        () => undefined,
        () => undefined,
      );
      queues.set(id, tail);
      try {
        return await job;
      } finally {
        if (queues.get(id) === tail) queues.delete(id);
      }
    },
    async load(id) {
      return rows.get(id);
    },
    async save(id, data) {
      rows.set(id, data);
    },
  };
}

/** Store local browser conversations in localStorage or sessionStorage using Web Locks. */
export function keyValueStorage(client: Storage, options?: Pick<ThreadStorage, 'prefix'>): ThreadStorage;

/** Store snapshots with an async Redis or Memcached client and an app lock shared by all workers. */
export function keyValueStorage(
  client: KeyValueClient,
  options: Pick<ThreadStorage, 'withLock' | 'prefix'>,
): ThreadStorage;

export function keyValueStorage(
  client: Storage | KeyValueClient,
  options: Partial<Pick<ThreadStorage, 'withLock' | 'prefix'>> = {},
): ThreadStorage {
  const prefix = options.prefix === undefined ? {} : { prefix: options.prefix };
  if ('getItem' in client) {
    const locks = typeof window !== 'undefined' && window.navigator.locks;
    if (!locks || !(client instanceof window.Storage)) {
      throw new TypeError('Browser storage requires Web Storage and Web Locks');
    }
    return {
      ...prefix,
      // Web Locks reserves names starting with a hyphen, which is valid in a storage prefix.
      withLock: async (id, work) => await locks.request('agent-inside:' + id, work),
      async load(id) {
        return client.getItem(id) ?? undefined;
      },
      async save(id, data) {
        client.setItem(id, data);
      },
    };
  }
  if (typeof options.withLock !== 'function') throw new TypeError('Key-value storage requires withLock');
  return {
    ...prefix,
    withLock: options.withLock,
    async load(id) {
      const result = await client.get(id);
      const value = result && typeof result === 'object' && 'value' in result ? result.value : result;
      if (value === null) return undefined;
      if (typeof value === 'string') return value;
      if (value instanceof Uint8Array) return new TextDecoder('utf-8', { fatal: true }).decode(value);
      throw new TypeError('Invalid stored snapshot');
    },
    async save(id, data) {
      const result = await client.set(id, data);
      if (result !== true && result !== 'OK') throw new Error('Failed to save thread');
    },
  };
}
