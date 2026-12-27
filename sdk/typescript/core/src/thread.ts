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
    async load(id) {
      const row = await backend.load(key(id));
      if (!row || row.compression === undefined) return row;
      const notes = row.compression;
      if (notes !== null && typeof notes === 'object' && !Array.isArray(notes)) return row;
      const { compression: _, ...rest } = row;
      return rest;
    },
    save(id, thread) {
      return backend.save(key(id), { ...thread, version: thread.version + 1 }, thread.version);
    },
  };
}

export function matchesVersion(row: { version: number } | undefined, expected: number) {
  return expected === 0 ? row === undefined : row?.version === expected;
}

function encodeNotes(notes: Thread['compression']) {
  try {
    return JSON.stringify(notes);
  } catch {
    return undefined; // Optional notes must not prevent recovery.
  }
}

export async function conversation(id: string | undefined, storage?: ThreadStorage, newThreadId?: string) {
  if (!storage) throw new TypeError('A saved thread needs storage');
  if (id !== undefined && !id.trim()) throw new Error('Cannot reopen thread');
  const threadId = id ?? newThreadId ?? crypto.randomUUID();
  const row = await storage.load(threadId);
  if (row !== undefined && (typeof row?.state !== 'string' || !Number.isSafeInteger(row.version) || row.version < 1))
    throw new TypeError('Invalid thread snapshot');
  let version = row?.version ?? 0;
  return {
    id: threadId,
    fresh: id === undefined,
    saved:
      row === undefined
        ? null
        : { state: JSON.parse(row.state), messages: row.messages, compressionJson: encodeNotes(row.compression) },
    async save(value: NonNullable<Command['save']>) {
      if (version === Number.MAX_SAFE_INTEGER) throw new RangeError('Thread version exhausted');
      const { added, state, messages, compressionJson } = value;
      const thread: Thread = { state: JSON.stringify(state), messages, version };
      if (compressionJson !== undefined) thread.compression = JSON.parse(compressionJson);
      // Tool data belongs only to the active snapshot, never to the chat archive.
      const archive = thread.messages
        .slice(thread.messages.length - added)
        .map(({ messageId, role, content }) => ({ messageId, role, content }));
      const saved = await storage.save(threadId, thread, archive);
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
