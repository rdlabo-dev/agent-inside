import { matchesVersion, storageKey } from './thread.js';
import type { ThreadStorage } from './types.js';

/** Store local demo threads in IndexedDB. Browser users can edit or copy snapshots. */
export function webStorage(options: { prefix?: string } = {}): ThreadStorage {
  const keyFor = storageKey(options.prefix);
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable');

  async function access<T>(
    id: string,
    mode: IDBTransactionMode,
    apply: (row: { state: string; version: number } | undefined, store: IDBObjectStore, key: string) => T,
  ): Promise<T> {
    const key = keyFor(id);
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

  return {
    load(id) {
      return access(id, 'readonly', row => row);
    },
    save(id, state, version) {
      return access(id, 'readwrite', (row, store, key) => {
        if (!matchesVersion(row, version)) return false;
        store.put({ state, version: version + 1 }, key);
        return true;
      });
    },
  };
}
