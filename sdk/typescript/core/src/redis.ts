import { leasedStorage } from './lease.js';
import script from './thread-script.js';
import type { ThreadStorage } from './types.js';

/** Store threads on a single Redis or Valkey primary with a connected node-redis client. Use a trusted prefix for each authorized scope. */
export function redisStorage(
  client: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  return leasedStorage(options.prefix, (key, token, operation, data) =>
    client.eval(script, {
      keys: [key, 'lock:' + key],
      arguments: data === undefined ? [operation, token] : [operation, token, data],
    }),
  );
}
