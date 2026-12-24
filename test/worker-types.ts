import { durableStorage, type ThreadStorage } from '@agent-inside/core';

declare const store: {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: string): Promise<void>;
};

const _storage: ThreadStorage = durableStorage(store, { prefix: 'guest' });
