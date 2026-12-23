import type { ThreadStorage } from './types.js';

export function conversation(id?: string) {
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const key = id ?? crypto.randomUUID();
  let fresh = id === undefined;
  let memory: string | undefined;
  let tail = Promise.resolve();
  async function locked<T>(
    storage: ThreadStorage | undefined,
    work: (saved: unknown, fresh: boolean, save: (value: unknown) => Promise<void>) => Promise<T>,
  ) {
    async function run() {
      const data = storage ? await storage.load(key) : memory;
      return work(data === undefined ? null : JSON.parse(data), fresh, async row => {
        const body = JSON.stringify(row);
        if (storage) await storage.save(key, body);
        else memory = body;
        fresh = false;
      });
    }
    if (storage) return storage.withLock(key, run);
    if (id !== undefined || (!fresh && memory === undefined)) throw new TypeError('A saved thread needs storage');
    const task = tail.then(run);
    tail = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  return {
    id: key,
    locked,
    get saved() {
      return !fresh;
    },
  };
}
