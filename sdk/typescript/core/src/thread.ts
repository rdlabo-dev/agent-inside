import type { ThreadStorage } from './types.js';

export function conversation(id?: string) {
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const key = id ?? crypto.randomUUID();
  let fresh = id === undefined;
  async function locked<T>(
    storage: ThreadStorage | undefined,
    work: (saved: unknown, fresh: boolean, save: (value: unknown) => Promise<void>) => Promise<T>,
  ) {
    if (!storage) throw new TypeError('A saved thread needs storage');
    return storage.withLock(key, async () => {
      const data = await storage.load(key);
      return work(data === undefined ? null : JSON.parse(data), fresh, async row => {
        await storage.save(key, JSON.stringify(row));
        fresh = false;
      });
    });
  }
  return {
    id: key,
    locked,
    get saved() {
      return !fresh;
    },
  };
}
