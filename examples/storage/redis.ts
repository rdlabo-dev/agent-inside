import type { ThreadStorage } from '@agent-inside/core';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import type { RedisClientType } from 'redis';

const script = readFileSync(new URL('./thread.lua', import.meta.url), 'utf8');

export function redisStorage(client: Pick<RedisClientType, 'eval'>, scope: string): ThreadStorage {
  const owner = new AsyncLocalStorage<string>();

  function command(key: string, operation: string, ...data: string[]) {
    const token = owner.getStore();
    if (!token) throw new Error('Missing thread lock');
    return client.eval(script, { keys: [key, 'lock:' + key], arguments: [operation, token, ...data] });
  }

  return {
    prefix: 'agent-inside:' + scope,
    withLock(key, work) {
      return owner.run(crypto.randomUUID(), async () => {
        if (!(await command(key, 'acquire'))) throw new Error('Thread busy');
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
      await command(key, 'save', data);
    },
  };
}
