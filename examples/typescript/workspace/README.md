# Connect an existing account screen

The [Workers handler](../../../sdk/typescript/auth/README.md) owns the
management endpoint. The app owns the login session, presentation and database.
These files are examples outside the published packages.

## Browser

For the consent page, `createWorkspaceClient` from
[account.mjs](account.mjs) accepts your management URL, session functions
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

[mysql.ts](mysql.ts) exports `createMysqlWorkspaceStore`. Supply a binding SQL tag,
a trusted table identifier, a primary executor and an atomic transaction callback.
The executor returns the full mysql2 result tuple. For example, with Drizzle:

```ts
import { sql } from 'drizzle-orm';
import { createMysqlWorkspaceStore } from './mysql.js';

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
