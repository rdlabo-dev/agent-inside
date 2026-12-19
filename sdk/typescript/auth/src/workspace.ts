import type { WorkspaceConnections } from './types/workspace-client.js';
import { scopeGrant, tokenIssueScope } from '@agent-inside/core/access';
import { authorizationErrorRedirect, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { workersProvider, workersGrant, type WorkersAuthOptions } from './workers-oauth.js';
import { actionInbox, tokenStore, type PendingAction, type WorkspaceStore } from './approvals.js';
import { ownsToken, personalTokens } from './tokens.js';
import { validSelection, resolveAccess, snapshot, validScopes, type Access, type Principal } from './policy.js';

import { approvalMinutes, tokenOptions, type TokenOptions, validToken, workspaceRoutes } from './workspace-policy.js';

type Environment = { OAUTH_KV: KVNamespace; OAUTH_PROVIDER?: OAuthHelpers; principal?: Principal };
/** Connects OAuth consent and management routes to the workspace store, membership checks and MCP handler. */
export interface WorkspaceOptions<C extends object> {
  resource: string;
  consentPage: string;
  managementPath: string;
  /** Supported OAuth scopes. Required scopes are the minimum for this resource. */
  scopesSupported: string[];
  requiredScopes?: string[];
  /** Allowed days in preferred order. Non-expiring tokens require explicit opt-in. */
  tokenLifetimes?: TokenOptions['lifetimes'];
  store?: WorkspaceStore;
  /** Resolve membership using the authenticated application principal. */
  authorize(principal: Principal): Promise<Access<C> | null>;
  mcp: WorkersAuthOptions<Environment, C>['mcp'];
}
function forbidden() {
  return new Response('Forbidden', { status: 403 });
}
function invalid() {
  return new Response('Invalid workspace request', { status: 400 });
}
function json(body: unknown) {
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}

/** The host supplies a principal only on its own authenticated management route. */
export function createWorkersWorkspace<C extends object>(options: WorkspaceOptions<C>) {
  const { store, managementPath, scopesSupported: scopes, requiredScopes: required = [] } = options;
  const authorize = options.authorize.bind(options);
  const target = new URL(options.resource);
  const resource = target.href;
  const consent = new URL(options.consentPage);
  if (target.protocol !== 'https:' || consent.protocol !== 'https:') throw new TypeError('HTTPS required');
  const audienceOf = (principal: Principal) => JSON.stringify([resource, snapshot(principal)]);
  const actionAudience = (principal: Principal, version: string) => JSON.stringify([audienceOf(principal), version]);
  const storage = store && scopes.includes(tokenIssueScope) ? tokenStore(store) : undefined;
  const tokens = storage && personalTokens({ storage }, resource, { authorize });
  const routes = workspaceRoutes(resource);
  const authorizeEndpoint = routes.authorize;

  async function manage(request: Request, api: OAuthHelpers, principal: Principal) {
    const access = await resolveAccess({ authorize }, principal);
    if (!access) return forbidden();
    const mayGrant = (requested: unknown): requested is string[] =>
      validScopes(requested) &&
      required.every(name => requested.includes(name)) &&
      new Set(requested).size === requested.length &&
      scopeGrant({ current: access.scopes, scopes, requested }).allowsRequested;
    const owner = principal.userId;
    const audience = audienceOf(principal);
    const pendingAudience = actionAudience(principal, access.credentialVersion);
    const isPending = (r: PendingAction) =>
      r.owner === owner && r.audience === pendingAudience && !r.approved && r.expiresAt > Date.now();
    async function listGrants() {
      const grants = [];
      let cursor: string | undefined;
      do {
        const page = await api.listUserGrants(owner, { limit: 100, cursor });
        grants.push(...page.items.filter(g => g.userId === owner && g.metadata?.audience === audience));
        cursor = page.cursor;
      } while (cursor);
      return grants;
    }
    const issuancePolicy = () =>
      tokens && required.every(name => access.scopes.includes(name))
        ? tokenOptions(scopeGrant({ current: access.scopes, scopes }).scopes, options.tokenLifetimes)
        : null;
    if (request.method === 'GET') {
      const [records, grants] = await Promise.all([store?.list(owner, true) ?? [], listGrants()]);
      return json({
        endpoint: resource,
        approvalMinutes,
        tokenOptions: issuancePolicy(),
        items: [
          ...grants.map(({ id, clientId, scope, metadata }) => ({
            kind: 'grant' as const,
            id,
            label: clientId,
            scopes: scope,
            resourceIds: metadata?.resourceIds,
          })),
          ...records.flatMap(r =>
            'principal' in r && ownsToken(r, principal, resource) && r.credentialVersion === access.credentialVersion
              ? [
                  {
                    id: r.id,
                    kind: 'token' as const,
                    label: r.label,
                    expiresAt: r.expiresAt,
                    lastUsedAt: r.lastUsedAt,
                    scopes: r.scopes,
                    resourceIds: r.resourceIds,
                  },
                ]
              : [],
          ),
        ],
        pending: records.flatMap(r =>
          'approved' in r && isPending(r)
            ? [
                {
                  id: r.id,
                  client: r.client,
                  preview: r.preview,
                  name: r.name,
                  expiresAt: r.expiresAt,
                },
              ]
            : [],
        ),
      } satisfies WorkspaceConnections);
    }
    if (request.method !== 'POST' || request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return invalid();
    const body = await request.json<Record<string, unknown>>().catch(() => null);
    if (!body) return invalid();
    const { action, id, resourceIds } = body;
    if (action === 'issue') {
      const policy = issuancePolicy();
      if (!policy || !store || !tokens) return forbidden();
      if (!validToken(body, policy) || !mayGrant(body.scopes) || !validSelection(access.resourceIds, resourceIds))
        return invalid();
      // Reserve before minting. A lost response must never cause a second mint.
      const { requestId } = body;
      if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(requestId))
        return invalid();
      const hash = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify([owner, audience, requestId])),
      );
      const key = 'issue:' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
      if (
        !(await store.insert(key, owner, {
          kind: 'issuance',
          id: crypto.randomUUID(),
          expiresAt: Date.now() + 86400000,
        }))
      )
        return new Response(null, { status: 409 });
      const days = body.lifetime ?? policy.lifetimes[0]!;
      return json(
        await tokens.issue({
          principal,
          scopes: body.scopes,
          resourceIds,
          label: body.label.trim(),
          expiresAt: days === 'never' ? null : Date.now() + days * 86400000,
        }),
      );
    }
    if (typeof id === 'string') {
      if (action === 'revokeToken' && tokens) await tokens.revoke(principal, id);
      else if (action === 'revokeGrant' && (await listGrants()).some(g => g.id === id))
        await api.revokeGrant(id, owner);
      else if (store && (action === 'approve' || action === 'decline')) {
        const records = await store.list(owner);
        if (!records.some(r => 'approved' in r && r.id === id && isPending(r))) return forbidden();
        if (!(await (action === 'approve' ? store.approve(owner, id) : store.decline(owner, id)))) return forbidden();
      } else return invalid();
      return json({ ok: true });
    }
    if (typeof body.query !== 'string' || !body.query.startsWith('?')) return invalid();
    const parsed = await api
      .parseAuthRequest(new Request(target.origin + authorizeEndpoint + body.query))
      .catch(() => null);
    if (
      !parsed ||
      parsed.resource !== resource ||
      parsed.responseType !== 'code' ||
      parsed.codeChallengeMethod !== 'S256' ||
      !parsed.codeChallenge
    )
      return invalid();
    if (!parsed.scope.length) parsed.scope = [...required];
    if (!mayGrant(parsed.scope)) return forbidden();
    if (action === 'describe') return json(await api.describeConsent(parsed));
    if (action === 'deny') return json({ redirectTo: authorizationErrorRedirect(parsed, 'access_denied') });
    if (action !== 'allow' || !validSelection(access.resourceIds, resourceIds)) return invalid();
    const grant = workersGrant(principal, access.credentialVersion, resourceIds);
    const { redirectTo } = await api.completeAuthorization({
      ...grant,
      metadata: { ...grant.metadata, audience },
      request: parsed,
      scope: parsed.scope,
    });
    return json({ redirectTo });
  }

  function provider(ctx: ExecutionContext) {
    return workersProvider<Environment, C>(
      {
        resourceMetadata: { resource },
        scopesSupported: scopes,
        requiredScopes: required,
        authorizeEndpoint,
        tokenEndpoint: routes.token,
        clientRegistrationEndpoint: routes.register,
        storage: storage && (() => storage),
        authorize,
        mcp: options.mcp,
        defaultHandler: {
          async fetch(request, env) {
            const url = new URL(request.url);
            if (url.pathname === managementPath && env.principal && env.OAUTH_PROVIDER)
              return manage(request, env.OAUTH_PROVIDER, env.principal);
            if (url.pathname !== authorizeEndpoint || request.method !== 'GET')
              return new Response(null, { status: 404 });
            const page = new URL(consent);
            page.hash = encodeURIComponent(url.search);
            return Response.redirect(page.href, 302);
          },
        },
      },
      async (request, { context, consumeApproval, challenge }, identity) => {
        // A refresh rotates the bearer, not the grant. PAT ids are digests, never raw bearer values.
        const credential = 'id' in identity ? identity.id : identity.grantId;
        const client = 'label' in identity && typeof identity.label === 'string' ? identity.label : identity.clientId;
        const audience = actionAudience(identity.principal, identity.credentialVersion);
        const approve =
          store && typeof credential === 'string' && credential
            ? actionInbox(
                store,
                identity.principal.userId,
                audience,
                client ?? 'Personal token',
                JSON.stringify([audience, 'id' in identity ? 'pat' : 'oauth', credential]),
              )
            : undefined;
        // Use dispatch time even if the token expires while the operation runs.
        const started = Date.now();
        const response = await options.mcp.handle(
          request,
          {
            context,
            consumeApproval: consumeApproval ?? approve ?? null,
          },
          challenge,
        );
        const personal = 'id' in identity && !('parent' in identity && identity.parent);
        if (response.ok && personal && typeof identity.id === 'string' && store?.recordTokenUse) {
          // A bookkeeping failure must never turn a completed mutation into a retry.
          const warn = () => console.warn('Token usage update failed');
          try {
            ctx.waitUntil(store.recordTokenUse(identity.id, started).catch(warn));
          } catch {
            warn();
          }
        }
        return response;
      },
    );
  }
  return {
    /** Dispatch a request for the configured origin using the Worker’s KV namespace and execution context. */
    fetch(request: Request, kv: KVNamespace, ctx: ExecutionContext, principal?: Principal) {
      if (new URL(request.url).origin !== target.origin) return forbidden();
      return provider(ctx).fetch(request, { OAUTH_KV: kv, principal }, ctx);
    },
  };
}
