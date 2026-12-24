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
      const { version, messages, lastSavedMessageId } = thread;
      return backend.save(
        key(id),
        { ...thread, version: version + 1, lastSavedMessageId: messages.at(-1)?.messageId ?? lastSavedMessageId },
        version,
      );
    },
  };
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
  let lastSavedMessageId = row?.lastSavedMessageId ?? 0;
  let version = row?.version ?? 0;
  return {
    id: threadId,
    fresh: id === undefined,
    saved: row === undefined ? null : { ...row, state: JSON.parse(row.state) },
    async save(value: NonNullable<Command['save']>) {
      if (version === Number.MAX_SAFE_INTEGER) throw new RangeError('Thread version exhausted');
      const saved = await storage.save(threadId, {
        ...value,
        state: JSON.stringify(value.state),
        version,
        lastSavedMessageId,
      });
      if (typeof saved !== 'boolean') throw new TypeError('Expected a boolean from storage.save');
      if (saved) {
        version++;
        lastSavedMessageId = value.lastSavedMessageId;
      }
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
