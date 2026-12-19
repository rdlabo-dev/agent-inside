// One controller per signed-in account. Close it on logout before rendering a new session.

export function createWorkspaceClient(options) {
  let active;
  function close() {
    const previous = active;
    active = undefined;
    previous?.close();
  }
  return {
    async open(fragment = '') {
      close();
      active = createSession(options);
      await active.open(fragment);
    },
    close,
    async refresh() {
      await active?.refresh();
    },
    async decide(allow, resourceIds) {
      const session = active;
      const url = await session?.decide(allow, resourceIds);
      return active === session ? url : undefined;
    },
    async withIssuer(show) {
      await active?.withIssuer(show);
    },
    async revoke(item) {
      await active?.revoke(item);
    },
    async approve(item) {
      await active?.resolve(item, true);
    },
    async decline(item) {
      await active?.resolve(item, false);
    },
  };
}

const empty = {
  signedOut: false,
  connections: null,
  consent: null,
  busy: false,
  failed: false,
};
function createSession(options) {
  const controller = new AbortController();
  const { signal } = controller;
  let state = empty;
  let user = null;
  let unsubscribe;
  let query = '';
  let listMode = false;
  let issuing;
  function publish(change) {
    if (signal.aborted) return;
    state = Object.freeze({ ...state, ...change });
    issuing?.publish(state);
    options.onChange(state);
  }
  function close(signedOut = false) {
    if (signal.aborted) return;
    controller.abort();
    issuing?.close();
    issuing = undefined;
    unsubscribe?.();
    user = null;
    query = '';
    state = { ...empty, signedOut };
    options.onChange(state);
  }
  function current() {
    if (signal.aborted) return false;
    if (user && options.isCurrent(user)) return true;
    close(true);
    return false;
  }
  async function request(body, issuance) {
    if (!user || !current()) throw new Error('Session changed');
    const headers = new Headers(await options.headers(user));
    headers.set('content-type', 'application/json');
    if (!current()) throw new Error('Session changed');
    const transport = new AbortController();
    const abort = () => transport.abort();
    const init = {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: transport.signal,
      headers,
      ...(body && { body: JSON.stringify(body) }),
    };
    if (issuance && issuing !== issuance) throw new Error('Dialog closed');
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 30000);
    try {
      if (issuance) issuance.submitted = true;
      const response = await (options.fetch ?? fetch)(options.url, init);
      if (!response.ok) {
        if (issuance && [400, 401, 403].includes(response.status)) issuance.submitted = false;
        throw new Error('Workspace request failed');
      }
      const result = await response.json();
      if (!current()) throw new Error('Session changed');
      return result;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  async function perform(work) {
    if (state.busy || !current()) return;
    publish({ busy: true, failed: false });
    try {
      const result = await work();
      if (current()) return result;
    } catch {
      if (current()) publish({ failed: true });
    } finally {
      publish({ busy: false });
    }
  }
  async function refresh() {
    const result = await request();
    if (current()) publish({ connections: result });
  }
  async function mutate(action, id) {
    if (issuing) return;
    await perform(async () => {
      await request({ action, id });
      await refresh();
    });
  }
  return {
    close,
    async open(fragment) {
      publish({ busy: true });
      try {
        const browser = globalThis;
        if (browser.window && browser.window.self !== browser.window.top)
          throw new Error('Embedded login is not allowed');
        const account = await options.authenticate();
        if (signal.aborted) return;
        user = account;
        if (!account || !current()) {
          close(true);
          return;
        }
        unsubscribe = options.watch(account, () => close(true));
        if (signal.aborted) {
          unsubscribe?.();
          return;
        }
        listMode = !fragment;
        if (listMode) return await refresh();
        query = decodeURIComponent(fragment.slice(1));
        const { clientName, clientId, redirectUri, scope } = await request({ action: 'describe', query });
        if (current())
          publish({
            consent: {
              clientName,
              clientId,
              redirectUri,
              requestedScopes: scope,
            },
          });
      } catch {
        publish({ failed: true });
      } finally {
        publish({ busy: false });
      }
    },
    async refresh() {
      if (!issuing && listMode) await perform(refresh);
    },
    async decide(allow, resourceIds) {
      if (!query || !state.consent) return;
      return perform(async () => {
        const { redirectTo } = await request({
          action: allow ? 'allow' : 'deny',
          ...(allow && { resourceIds }),
          query,
        });
        query = '';
        return redirectTo;
      });
    },
    async withIssuer(show) {
      const policy = state.connections?.tokenOptions;
      if (!policy || issuing || state.busy || !current()) return;
      const view = tokenView();
      issuing = view;
      try {
        await show({
          options: policy,
          subscribe(listener) {
            if (!current() || issuing !== view) {
              listener(null);
              return () => {};
            }
            return view.subscribe(listener, state);
          },
          async issue(input) {
            if (issuing !== view || view.submitted || !current()) return;
            await perform(async () => {
              if (!validToken(input, policy)) throw new Error('Invalid token request');
              const requestId = crypto.randomUUID();
              const { secret } = await request(
                {
                  action: 'issue',
                  requestId,
                  label: input.label.trim(),
                  scopes: input.scopes,
                  lifetime: input.lifetime,
                  resourceIds: input.resourceIds,
                },
                view,
              );
              if (issuing !== view || !current()) return;
              if (typeof secret !== 'string' || !secret) throw new Error('Missing token');
              view.secret = secret;
            });
          },
        });
      } finally {
        view.close();
        issuing = undefined;
        if (view.submitted && current()) await perform(refresh);
      }
    },
    async revoke(item) {
      if (state.connections?.items.includes(item))
        await mutate(item.kind === 'token' ? 'revokeToken' : 'revokeGrant', item.id);
    },
    async resolve(item, approved) {
      if (state.connections?.pending.includes(item)) await mutate(approved ? 'approve' : 'decline', item.id);
    },
  };
}
function tokenView() {
  const listeners = new Set();
  let closed = false;
  return {
    submitted: false,
    secret: '',
    subscribe(listener, state) {
      if (closed) listener(null);
      else {
        listeners.add(listener);
        listener(this.snapshot(state));
      }
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot({ busy, failed }) {
      return Object.freeze({
        busy,
        failed,
        uncertain: this.submitted && !busy && !this.secret,
        secret: this.secret,
      });
    },
    publish(state) {
      for (const listener of listeners) listener(this.snapshot(state));
    },
    close() {
      closed = true;
      this.secret = '';
      for (const listener of listeners) listener(null);
      listeners.clear();
    },
  };
}

// Check the displayed choices before submitting. The server rechecks the current grant.
function validToken({ label, scopes, lifetime }, choices) {
  return (
    typeof label === 'string' &&
    label.trim().length > 0 &&
    label.length <= 80 &&
    Array.isArray(scopes) &&
    scopes.length > 0 &&
    scopes.every(scope => choices.scopes.includes(scope)) &&
    (lifetime === undefined || choices.lifetimes.includes(lifetime))
  );
}
