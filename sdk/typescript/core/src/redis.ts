import { AsyncLocalStorage } from 'node:async_hooks';
import script from './thread-script.js';
import type { ThreadStorage } from './types.js';

const owner = new AsyncLocalStorage<string>();

/** Store threads on a single Redis or Valkey primary with a connected node-redis client. Use a trusted prefix for each authorized scope. */
export function redisStorage(
  client: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  function command(key: string, operation: string, ...data: string[]) {
    const token = owner.getStore();
    if (!token) throw new Error('Missing thread lock');
    return client.eval(script, { keys: [key, 'lock:' + key], arguments: [operation, token, ...data] });
  }

  return {
    ...(options.prefix === undefined ? {} : { prefix: options.prefix }),
    withLock(key, work) {
      return owner.run(crypto.randomUUID(), async () => {
        if ((await command(key, 'acquire')) !== 'OK') throw new Error('Thread busy');
        // Renew only while work is running. Every save also checks ownership atomically.
        let timer: NodeJS.Timeout;
        let done = false;
        async function renew() {
          try {
            await command(key, 'renew');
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
          await command(key, 'release');
        }
      });
    },
    async load(key) {
      const data = await command(key, 'load');
      if (data === null) return undefined;
      if (typeof data !== 'string') throw new Error('Invalid snapshot');
      return data;
    },
    async save(key, data) {
      if ((await command(key, 'save', data)) !== 'OK') throw new Error('Thread save failed');
    },
  };
}
