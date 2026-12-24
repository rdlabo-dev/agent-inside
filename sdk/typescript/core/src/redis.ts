import { storageKey } from './thread.js';
import script from './thread-script.js';
import type { ThreadStorage } from './types.js';

/** Store threads on a Redis or Valkey primary with node-redis. Scope the key prefix to the authorized caller. */
export function redisStorage(
  client: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> },
  options: { prefix?: string } = {},
): ThreadStorage {
  const keyFor = storageKey(options.prefix);
  function run(id: string, ...args: string[]) {
    return client.eval(script, { keys: [keyFor(id)], arguments: args });
  }
  return {
    async load(id) {
      const row = await run(id);
      if (row === null) return undefined;
      if (!Array.isArray(row) || typeof row[0] !== 'string') throw new Error('Invalid thread snapshot');
      return { state: row[0], version: Number(row[1]) };
    },
    async save(id, state, version) {
      const result = await run(id, String(version), state);
      if (result !== 0 && result !== 1) throw new TypeError('Invalid Redis save result');
      return result === 1;
    },
  };
}
