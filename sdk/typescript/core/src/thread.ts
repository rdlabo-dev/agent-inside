import type { ThreadStorage } from './types.js';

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

/** Serialize work per key in one JavaScript isolate. Reuse the returned function across callers sharing a store. */
export function memoryLock(): ThreadStorage['withLock'] {
  const queues = new Map<string, Promise<void>>();
  return async function withLock(id, work) {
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
  };
}

/** Create an independent in-memory store for one authorized scope in a single process. Reuse it across calls. */
export function memoryStorage(): ThreadStorage {
  const rows = new Map<string, string>();
  return {
    withLock: memoryLock(),
    async load(id) {
      return rows.get(id);
    },
    async save(id, data) {
      rows.set(id, data);
    },
  };
}
