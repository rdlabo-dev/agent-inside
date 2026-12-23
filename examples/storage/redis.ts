import { memoryStorage, type ThreadStorage } from '@agent-inside/core';
import type { RedisClientType } from 'redis';

// All access to these keys must go through this module in one Node process.
const queue = memoryStorage();

export function redisStorage(client: Pick<RedisClientType, 'get' | 'set'>, scope: string): ThreadStorage {
  return {
    prefix: 'agent-inside:' + scope,
    withLock: queue.withLock,
    async load(key) {
      return (await client.get(key)) ?? undefined;
    },
    async save(key, data) {
      if ((await client.set(key, data)) !== 'OK') throw new Error('Thread save failed');
    },
  };
}
