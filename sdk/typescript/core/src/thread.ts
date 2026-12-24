import type { ThreadStorage } from './types.js';

export function storageKey(prefix = 'agent-inside') {
  if (typeof prefix !== 'string') throw new TypeError('Expected a string storage prefix');
  return (id: string) => (prefix ? prefix + ':' + id : id);
}

export function matchesVersion(row: { version: number } | undefined, expected: number) {
  return expected === 0 ? row === undefined : row?.version === expected;
}

export async function conversation(id: string | undefined, storage?: ThreadStorage) {
  if (!storage) throw new TypeError('A saved thread needs storage');
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const threadId = id ?? crypto.randomUUID();
  const row = await storage.load(threadId);
  if (row !== undefined && (typeof row?.state !== 'string' || !Number.isSafeInteger(row.version) || row.version < 1))
    throw new TypeError('Invalid thread snapshot');
  let version = row?.version ?? 0;
  return {
    id: threadId,
    fresh: id === undefined,
    saved: row === undefined ? null : JSON.parse(row.state),
    async save(value: unknown) {
      if (version === Number.MAX_SAFE_INTEGER) throw new RangeError('Thread version exhausted');
      const saved = await storage.save(threadId, JSON.stringify(value), version);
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
  const rows = new Map<string, { state: string; version: number }>();
  return {
    async load(id) {
      const row = rows.get(id);
      return row && { ...row };
    },
    async save(id, state, version) {
      if (!matchesVersion(rows.get(id), version)) return false;
      rows.set(id, { state, version: version + 1 });
      return true;
    },
  };
}
