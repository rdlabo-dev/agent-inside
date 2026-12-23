import type { ThreadStorage } from '@agent-inside/core';

// Only for local demos. The browser user can edit or copy the snapshots.
export function webStorage(store: Storage, scope: string): ThreadStorage {
  if (typeof window === 'undefined' || !window.navigator.locks || !(store instanceof window.Storage)) {
    throw new Error('Use a browser with Web Locks');
  }
  return {
    prefix: 'agent-inside:' + scope,
    async withLock(key, work) {
      return await window.navigator.locks.request(key, work);
    },
    async load(key) {
      return store.getItem(key) ?? undefined;
    },
    async save(key, data) {
      store.setItem(key, data);
    },
  };
}
