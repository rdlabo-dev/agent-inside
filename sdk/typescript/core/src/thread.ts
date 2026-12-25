import type { Thread, ThreadStorage, Command } from './types.js';

export function keyValueStorage(
  backend: {
    load(key: string): Promise<Thread | undefined>;
    save(key: string, next: Thread, expected: number): Promise<boolean>;
  },
  prefix = 'agent-inside',
): ThreadStorage {
  if (typeof prefix !== 'string') throw new TypeError('Expected a string storage prefix');
  const key = (id: string) => (prefix ? prefix + ':' + id : id);
  return {
    load: id => backend.load(key(id)),
    save(id, thread) {
      return backend.save(key(id), { ...thread, version: thread.version + 1 }, thread.version);
    },
  };
}

export function matchesVersion(row: { version: number } | undefined, expected: number) {
  return expected === 0 ? row === undefined : row?.version === expected;
}

function finiteJson(value: unknown, active = new WeakSet<object>()): boolean {
  if (typeof value === 'number') return Number.isFinite(value);
  if (!value || typeof value !== 'object') return true;
  if (active.has(value)) return false;
  active.add(value);
  try {
    return Object.values(value).every(entry => finiteJson(entry, active));
  } finally {
    active.delete(value);
  }
}

export async function conversation(id: string | undefined, storage?: ThreadStorage) {
  if (!storage) throw new TypeError('A saved thread needs storage');
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const threadId = id ?? crypto.randomUUID();
  const row = await storage.load(threadId);
  if (row !== undefined && (typeof row?.state !== 'string' || !Number.isSafeInteger(row.version) || row.version < 1))
    throw new TypeError('Invalid thread snapshot');
  let compression: string | undefined;
  if (row?.compression !== undefined) {
    if (typeof row.compression === 'string') compression = row.compression;
    else
      try {
        const serialized = JSON.stringify(row.compression);
        compression = finiteJson(row.compression) ? serialized : undefined;
      } catch {
        compression = undefined;
      }
  }
  let version = row?.version ?? 0;
  return {
    id: threadId,
    fresh: id === undefined,
    saved: row === undefined ? null : { ...row, state: JSON.parse(row.state), compression },
    async save(value: NonNullable<Command['save']>) {
      if (version === Number.MAX_SAFE_INTEGER) throw new RangeError('Thread version exhausted');
      const { added, state, ...thread } = value;
      const saved = await storage.save(
        threadId,
        { ...thread, state: JSON.stringify(state), version },
        thread.messages.slice(thread.messages.length - added),
      );
      if (typeof saved !== 'boolean') throw new TypeError('Expected a boolean from storage.save');
      if (saved) version++;
      return saved;
    },
    get persisted() {
      return version !== 0;
    },
  };
}

/** Create an independent in-memory store for one authorized scope in a single process. Reuse it across calls. */
export function memoryStorage(): ThreadStorage {
  const rows = new Map<string, Thread>();
  return keyValueStorage(
    {
      async load(id) {
        const row = rows.get(id);
        return structuredClone(row);
      },
      async save(id, next, version) {
        if (!matchesVersion(rows.get(id), version)) return false;
        rows.set(id, structuredClone(next));
        return true;
      },
    },
    '',
  );
}
