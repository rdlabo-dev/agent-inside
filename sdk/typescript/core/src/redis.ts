import { keyValueStorage } from './thread.js';
import script from './thread-script.js';
import type { ThreadStorage } from './types.js';

function portableNumbers(value: unknown, active = new WeakSet<object>()): boolean {
  if (typeof value === 'number') return Number.isSafeInteger(value);
  if (!value || typeof value !== 'object') return true;
  if (active.has(value)) return false;
  active.add(value);
  try {
    return Object.values(value).every(entry => portableNumbers(entry, active));
  } finally {
    active.delete(value);
  }
}

/** Store threads on a Redis or Valkey primary with node-redis. Scope the key prefix to the authorized caller. */
export function redisStorage(
  client: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> },
  options: { prefix?: string } = {},
): ThreadStorage {
  function run(id: string, ...args: string[]) {
    return client.eval(script, { keys: [id], arguments: args });
  }
  return keyValueStorage(
    {
      async load(id) {
        const row = await run(id);
        if (row === null) return undefined;
        if (!Array.isArray(row) || typeof row[0] !== 'string') throw new Error('Invalid thread snapshot');
        const thread = JSON.parse(row[0]);
        if (thread.version !== Number(row[1])) throw new Error('Invalid thread version');
        return thread;
      },
      async save(id, next, version) {
        const compression = next.compression;
        const future =
          compression !== undefined &&
          typeof compression !== 'string' &&
          typeof compression.version === 'number' &&
          compression.version > 1;
        const opaque = compression !== undefined && typeof compression !== 'string' && !portableNumbers(compression);
        const wire = future || opaque ? { ...next, compression: JSON.stringify(compression) } : next;
        const result = await run(id, String(version), JSON.stringify(wire));
        if (result !== 0 && result !== 1) throw new TypeError('Invalid Redis save result');
        return result === 1;
      },
    },
    options.prefix,
  );
}
