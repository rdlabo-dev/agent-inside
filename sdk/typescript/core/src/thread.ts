export interface ThreadStorage {
  withLock<T>(id: string, work: () => Promise<T>): Promise<T>;
  load(id: string): Promise<string | undefined>;
  save(id: string, data: string): Promise<void>;
}

export function conversation(storage?: ThreadStorage, id?: string) {
  if (id !== undefined && (!storage || !id.trim())) throw new Error('Cannot reopen thread');
  const key = id ?? crypto.randomUUID();
  let fresh = id === undefined;
  let memory: string | undefined;
  let tail = Promise.resolve();
  async function locked<T>(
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
