# @agent-inside/auth

Share an app's tools with an MCP client using an existing OAuth issuer or
personal access tokens. If middleware already verifies each request and
builds the caller's authorized services, use [MCP alone](https://github.com/rdlabo-dev/agent-inside/blob/main/sdk/typescript/mcp/README.md).

Using a Cloudflare authorization Worker? [Connect its Service Binding](#cloudflare-workers).

## Connect an existing issuer

Send the access token in the Authorization header on each request. A malformed
Bearer credential or an `access_token` query parameter returns HTTP 400 before
verification. A missing, expired or invalid token returns HTTP 401. See the
[MCP authorization requirements](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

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

const resource = 'https://shop.example/mcp';
const auth = createAuth({
  resource,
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

Mount both routes on the resource origin. For example, in Hono:

```ts
app.get(new URL(auth.metadataUrl).pathname, () => auth.metadata());
app.all(new URL(resource).pathname, c => mcp.handle(c.req.raw));
```

An unauthenticated MCP request returns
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

## Cloudflare Workers

If your issuer uses [Cloudflare’s split Workers setup](https://developers.cloudflare.com/agents/model-context-protocol/authorization/),
bind its private `validateToken(resource, token)` method as `AUTH_SERVER`.
Keep login, consent and token issuance on the authorization Worker. The
resource Worker only needs the packages above.

Configure `issuer` and `binding` for the same authorization server.
Clients discover the issuer URL through resource metadata. The Worker
validates tokens through the binding. Your deployment must keep them
in sync because the adapter cannot verify that pairing.

```ts
import { env } from 'cloudflare:workers';
import { createAuth } from '@agent-inside/auth';
import { cloudflare } from '@agent-inside/auth/cloudflare';
import { createMcpServer } from '@agent-inside/mcp';
import { authorize, tools } from './app';

const auth = createAuth({
  resource: 'https://shop.example/mcp',
  oauth: cloudflare({ issuer: 'https://id.example', binding: env.AUTH_SERVER }),
  authorize,
});

const mcp = createMcpServer({ name: 'shop', version: '1', tools, auth });
```

To accept [personal tokens](#personal-tokens) on the same endpoint, add `storage`
to `createAuth`. With storage enabled, reserve the `ai_pat_` prefix for personal
tokens. These credentials never go to the OAuth verifier.

Serve `auth.metadata()` at
`auth.metadataUrl` and `mcp.handle(request)` at the exact registered resource.
Use the same membership lookup as above. At consent, store the membership’s
`credentialVersion` and any selected `resourceIds` in `props`. For app-specific
identifiers, store only the fields that identify the membership, for example
`props: { credentialVersion, principal: { workspace, project } }`.
Preserve that snapshot on refresh. The verified token supplies the user ID
and scopes. Never put `userId` in `props.principal`. Existing grants with
top-level `tenantId` or `scopeId` still work. Mixing both forms is rejected.

Check that an authorized read appears in `tools/list`. Actions remain hidden
until the membership provides [`consumeApproval`](https://github.com/rdlabo-dev/agent-inside/blob/main/sdk/typescript/mcp/README.md#host-approval).
A revoked grant must stop the call even if the user just approved the change.

Pass only stable identity fields to `principal`. Only `userId` is required.
Use your own identifiers, such as `{ userId, workspace, project }`. Every
field participates in credential ownership. Pass a deliberate projection
of the verified identity, never a whole session or a token payload.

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
CSRF controls. Derive the principal from the session. Return
`canIssueTokens: true` in `authorize` only when the current member may
create a token. This permission stays on the server. The requested scopes
and selected resources must be within the member's current access.

```ts
const { id, secret } = await auth.tokens.issue({
  principal, label: 'Warehouse', scopes: ['inventory.read'],
  expiresAt: Date.now() + 3600000,
});
```

Show the secret once. Persist the complete token record by digest with
`get`, `put`, `delete` and `list`. Use consistent reads after revocation.
Use `auth.tokens.list(principal)` to display the label, scopes, selected
resource IDs (if any) and expiry. Pass the returned ID to
`auth.tokens.revoke(principal, id)`. Only the store sees the full record.

## Moving an existing deployment

Stop serving the old OAuth-to-PAT exchange. Revoke delegated tokens and
reissue them through the signed-in app after checking current access.
A token with a stored parent grant is rejected. Never strip the parent or
selected resource IDs from a stored token. Replace the SDK-specific
`tokens.issue` scope with the app's issuance check before enabling issuance.

Replace `createWorkersOAuthProvider` with the [Service Binding setup](#cloudflare-workers) when splitting Workers. Configure discovery,
client registration, PKCE, consent, refresh and revocation at the external
authorization server. Require fresh consent when changing issuers. Retire
old credentials and check that the new issuer targets this resource.

OAuth consent grants access to tools. A write can still require a separate
decision about its exact preview. Before retiring an approval inbox, stop
new requests and finish or expire pending decisions. If nothing ran, request
a new preview and decision in the app. Reconcile uncertain writes against
the business ledger before retrying.
