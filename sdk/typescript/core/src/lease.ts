import { AsyncLocalStorage } from 'node:async_hooks';
import type { ThreadStorage } from './types.js';

export function leasedStorage(
  prefix: string | undefined,
  command: (
    key: string,
    token: string,
    operation: 'acquire' | 'renew' | 'release' | 'load' | 'save',
    data?: string,
  ) => Promise<unknown>,
): ThreadStorage {
  const owner = new AsyncLocalStorage<string>();
  function run(key: string, operation: Parameters<typeof command>[2], data?: string) {
    const token = owner.getStore();
    if (!token) throw new Error('Missing thread lock');
    return command(key, token, operation, data);
  }
  return {
    prefix,
    withLock(key, work) {
      return owner.run(crypto.randomUUID(), async () => {
        if ((await run(key, 'acquire')) !== 'OK') throw new Error('Thread busy');
        // Renew only while work is running. Every save also checks ownership atomically.
        let timer: NodeJS.Timeout;
        let done = false;
        async function renew() {
          try {
            await run(key, 'renew');
            if (!done) timer = setTimeout(renew, 10000);
          } catch {
            // Stop renewing. The server rejects stale saves and releases.
          }
        }
        timer = setTimeout(renew, 10000);
        try {
          return await work();
        } finally {
          done = true;
          clearTimeout(timer);
          await run(key, 'release');
        }
      });
    },
    async load(key) {
      const data = await run(key, 'load');
      if (data === null) return undefined;
      if (typeof data !== 'string') throw new Error('Invalid snapshot');
      return data;
    },
    async save(key, data) {
      if ((await run(key, 'save', data)) !== 'OK') throw new Error('Thread save failed');
    },
  };
}
