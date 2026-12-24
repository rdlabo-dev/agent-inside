import { durableStorage, type ThreadStorage } from '@agent-inside/core';

declare const store: {
  get<T>(key: string): Promise<T | undefined>;
  transaction<T>(
    work: (tx: {
      get<V>(key: string): Promise<V | undefined>;
      put(key: string, value: unknown): Promise<void>;
    }) => Promise<T>,
  ): Promise<T>;
};

const _storage: ThreadStorage = durableStorage(store, { prefix: 'guest' });
