import type { ThreadStorage } from './types.js';

/** Store local demo threads in localStorage or sessionStorage using Web Locks. Browser users can edit or copy snapshots. */
export function webStorage(
  store: { getItem(key: string): string | null; setItem(key: string, data: string): void },
  options: Pick<ThreadStorage, 'prefix'> = {},
): ThreadStorage {
  if (typeof window === 'undefined' || !window.navigator.locks || !(store instanceof window.Storage)) {
    throw new Error('Use a browser with Web Locks');
  }
  return {
    ...(options.prefix === undefined ? {} : { prefix: options.prefix }),
    async withLock(key, work) {
      return await window.navigator.locks.request('agent-inside:' + key, work);
    },
    async load(key) {
      return store.getItem(key) ?? undefined;
    },
    async save(key, data) {
      store.setItem(key, data);
    },
  };
}
