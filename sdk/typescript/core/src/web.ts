import { matchesVersion, keyValueStorage } from './thread.js';
import type { Thread, ThreadStorage } from './types.js';

/** Store local demo threads in IndexedDB. Browser users can edit or copy snapshots. */
export function webStorage(options: { prefix?: string } = {}): ThreadStorage {
  const storage = keyValueStorage(
    {
      load: id => access(id, 'readonly', row => row),
      save: (id, next, version) =>
        access(id, 'readwrite', (row, store, key) => {
          if (!matchesVersion(row, version)) return false;
          store.put(next, key);
          return true;
        }),
    },
    options.prefix,
  );
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable');

  async function access<T>(
    key: string,
    mode: IDBTransactionMode,
    apply: (row: Thread | undefined, store: IDBObjectStore, key: string) => T,
  ): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('agent-inside:threads', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('threads');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    try {
      return new Promise<T>((resolve, reject) => {
        const tx = db.transaction('threads', mode);
        const store = tx.objectStore('threads');
        const read = store.get(key);
        let result: T;
        read.onsuccess = () => {
          result = apply(read.result, store, key);
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      // Closing waits for this transaction and releases the connection for upgrades.
      db.close();
    }
  }

  return storage;
}
