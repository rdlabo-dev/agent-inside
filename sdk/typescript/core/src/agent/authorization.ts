import { AccessRevoked } from '../tools/contract.js';
import { historyKey, type StateStore } from '../conversation/thread-store.js';
import type { ThreadState } from '../conversation/thread-state.js';
import type { ResolvedRequest } from './request.js';

export interface AuthorizedThread extends Pick<ResolvedRequest, 'signal' | 'context'> {
  activeNames: ReadonlySet<string>;
  key: string;
  state?: ThreadState;
  reauthorize?: () => Promise<void>;
}

// Call inside serialize. The queue identity stays stable while membership may change.
export async function loadAuthorized(
  store: StateStore | undefined,
  lock: string,
  request: ResolvedRequest,
  select: (context?: object) => string[],
): Promise<AuthorizedThread | null> {
  const { signal, refresh } = request;
  signal?.throwIfAborted();
  const context = refresh ? await refresh() : request.context;
  signal?.throwIfAborted();
  if (context === null) return null;
  const activeNames = select(context);
  const key = historyKey(lock, activeNames);
  const state = await store?.load(key);
  signal?.throwIfAborted();
  return {
    key,
    state,
    signal,
    context,
    activeNames: new Set(activeNames),
    reauthorize:
      refresh || state?.interrupt?.state === 'claimed' || state?.write?.state === 'claimed'
        ? async () => {
            const current = refresh ? await refresh() : context;
            signal?.throwIfAborted();
            if (current === null || historyKey(lock, select(current)) !== key) throw new AccessRevoked();
          }
        : undefined,
  };
}
