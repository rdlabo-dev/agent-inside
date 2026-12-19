# @agent-inside/auth

Share an app's tools with an MCP client using an existing OAuth issuer or
personal access tokens. If middleware already verifies each request and
builds the caller's authorized services, use [MCP alone](https://github.com/rdlabo-dev/agent-inside/blob/main/sdk/typescript/mcp/README.md).

## Connect an existing issuer

```sh
npm install @agent-inside/core @agent-inside/mcp @agent-inside/auth
```

Use your issuer's verifier and the same membership lookup and services as
the rest of your app. This setup needs no personal token store, management
UI or MySQL adapter. In this example the stock tool uses
`enabled: context => context.canReadStock`.

```ts
import { createAuth } from '@agent-inside/auth';
import { createMcpServer } from '@agent-inside/mcp';
import { membership, oauth, tools } from './app';

const auth = createAuth({
  resource: 'https://shop.example/mcp',
  oauth,
  async authorize({ userId }) {
    const member = await membership(userId);
    if (!member) return null;
    return {
      accessVersion: member.version,
      scopes: member.scopes,
      context: ({ scopes }) => member.servicesFor(scopes),
    };
  },
});

const mcp = createMcpServer({ name: 'shop', version: '1', tools, auth });
```

Serve `mcp.handle(request)` at the exact HTTPS resource URL and
`auth.metadata()` at `auth.metadataUrl`. An unauthenticated MCP request returns
401 with a Bearer challenge pointing to that metadata. A client with a stock
read grant should see the lookup in `tools/list`. Removing the permission
must hide it and block direct calls.

- Implement `oauth.verify(token, resource)` with your issuer SDK. Verify
  signature, issuer, audience and expiry. Set `oauth.issuer` to the issuer
  URL. Return null on invalid credentials or return the verified
  `{ principal, credentialVersion, scopes }` captured at consent.
- A principal needs only `userId`. Include `tenantId` and `scopeId` when they
  identify a membership. Change `accessVersion` whenever visibility changes.
  It also invalidates old credentials unless you supply a separate stable
  `credentialVersion` for that membership. Never reuse it after a user leaves
  and rejoins. Preserve the original value on refresh.
- Auth intersects current and granted scopes before calling `context`.
  Bind services to that result. Keep ownership checks in the service and
  reuse the tool's `enabled` predicate. Return null to deny access.
  The bearer server checks access again before execution.

## Select stores at consent

Use the app's own store picker. Return the current store IDs as
`resourceIds` alongside `scopes` in `authorize`. Save the selected IDs on
the grant and return them from the verifier. Bind queries to the selected
stores in `context({ scopes, resourceIds })`. Auth requires a nonempty
selection within current membership and rejects stale selections.
Omit IDs on both sides for apps without a picker. Store IDs are distinct
from the OAuth resource URL.

For additional OAuth consent, membership may supply `stepUp(context, tool)`.
Return the full set of scopes needed for an operation only when the user
can obtain it and the client may discover it. Return undefined for private
tools, role denials and excluded stores. A single denied call can then
receive a 403 `insufficient_scope` challenge. Personal tokens never step up.

## Personal tokens

Supply a durable `storage` to enable `auth.tokens`. You can omit `oauth` for a
PAT-only endpoint. Protect management requests with application login and
CSRF controls. Derive the principal from the session.

```ts
const { id, secret } = await auth.tokens.issue({
  principal, label: 'Warehouse', scopes: ['inventory.read'],
  expiresAt: Date.now() + 3600000,
});
```

Show the secret once. Persist the complete token record by digest with
`get`, `put`, `delete` and `list`. Use consistent reads after revocation.
Use `auth.tokens.list(principal)` and `auth.tokens.revoke(principal, id)`.
Issuance requires `tokens.issue` plus every requested scope. Personal
tokens cannot receive `tokens.issue`.

To delegate from OAuth, also provide `activeScopes(parent)` to check the
live parent grant by principal, client and grant ID. Return null on
revocation. The verifier must supply `clientId`, `grantId` and `expiresAt`
in Unix milliseconds. Serve `auth.issueToken(request)` at POST
`/mcp/tokens` for a resource at `/mcp`. Send a JSON label, scopes and
expiry. Child credentials inherit selected IDs unless narrowed and cannot
outlive the parent. Keep this endpoint out of the tool catalog.

## Cloudflare Workers

Install `@cloudflare/workers-oauth-provider`. Import
`createWorkersOAuthProvider` from `@agent-inside/auth/cloudflare` to
connect your own consent handler. Pass a manual MCP server, the provider's
OAuth configuration and `authorize(principal, env)`. At consent validate
the selection against current membership and spread
`workersGrant(principal, credentialVersion, resourceIds)` into
`completeAuthorization`. Cloudflare owns discovery, registration and refresh.

For a hosted management endpoint, the same entry point provides
`createWorkspaceHandler`.

```ts
const workspace = createWorkspaceHandler({
  resource: 'https://shop.example/mcp',
  managementPath: '/account/connections',
  consentPage: 'https://shop.example/connect',
  scopesSupported: ['inventory.read'],
  mcp: createMcpServer({ name: 'shop', version: '1', tools }),
});
```

Route `workspace.paths` and `workspace.managementPath` to
`workspace.handle(request, { kv, executionCtx, authorize, principal })`.
Use the original Workers context. Require a signed-in principal and CSRF
protection on the management route. Use `requiredScopes` for any minimum
access shared by all calls. Reads need no additional store.

For the consent page, `createWorkspaceClient` from
`@agent-inside/auth/client` accepts your management URL, session functions
(`authenticate`, `headers`, `isCurrent`, `watch`) and `onChange`. Invalidate
on logout or account replacement. Open with `client.open(location.hash)`
and remove the fragment from browser history. Show the verified client,
redirect URI and requested scopes. Navigate to the URL returned by
`client.decide(allow, resourceIds)` only after the user's decision.

Open without a fragment to manage connections. Use `client.revoke(item)`.
For token issuance, supply a store and include `tokens.issue` in supported
and permitted scopes. `tokenLifetimes` lists days in preferred order
(default `[90, 30, 7]`). Non-expiring tokens require explicit `'never'`.
Inside `client.withIssuer`, subscribe to the issuer and call
`issuer.issue({ label, scopes, resourceIds })`. Keep the callback active
until the user saves the secret. On an uncertain outcome check connections
before retrying. Close the client on teardown.

## Approvals

Reuse your [approval journal](https://github.com/rdlabo-dev/agent-inside/blob/main/sdk/typescript/mcp/README.md#host-approval) via
`consumeApproval` on current access, or supply a workspace store for the
built-in inbox. Show the requesting client and the preview's summary,
changes and warnings. Use `client.approve(item)` or `client.decline(item)`.
Approval never performs the write. A matching call consumes it once.
Persist the returned idempotency key with the business operation.

### MySQL 8 storage

`@agent-inside/auth/mysql` exports `createMysqlWorkspaceStore`. Supply a binding SQL tag,
a trusted table identifier, a primary executor and an atomic transaction callback.
The executor returns the full mysql2 result tuple. For example, with Drizzle:

```ts
import { sql } from 'drizzle-orm';
import { createMysqlWorkspaceStore } from '@agent-inside/auth/mysql';

const store = createMysqlWorkspaceStore({
  sql: sql<unknown>,
  table: accessTable,
  execute: statement => db.execute(statement),
  transaction: work => db.transaction(tx => work(statement => tx.execute(statement))),
});
```

Use an InnoDB table with unique `record_key` (80 characters) and `id` (64 characters),
`user_id` matching your principal IDs, `expires_at BIGINT UNSIGNED`, `approved BOOLEAN DEFAULT FALSE`
and `data JSON`. All columns are required. Index `(user_id, expires_at)` and `expires_at`.
Use case-sensitive identifiers and strict SQL mode. Non-expiring tokens retain a null expiry in JSON.
