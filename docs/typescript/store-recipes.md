# Implement a conversation store

## Test a restart

Run `node examples/typescript/resume.mjs` after `npm ci` at the repository root.
The [example](../../examples/typescript/resume.mjs) reopens a temporary file
store with a second agent. Expect `Four seats.` followed by `Yes, four.`
The second agent uses the original thread ID and authorized session. Its scripted
model only answers “Yes, four.” if it sees the first reply in the restored
conversation. The [file store](../../examples/typescript/file-threads.mjs)
uses atomic replacement and plaintext files with a single writer.

## SQLite in one Node.js isolate

Copy [sqlite-threads.mjs](../../examples/typescript/sqlite-threads.mjs).
Create one store and pass it to each agent with `createAgent({ model, tools, storage: { conversations } })`. Its queue lives in one instance. A second instance, worker thread
or process opening the same database bypasses that queue.

```js
import { DatabaseSync } from 'node:sqlite';
import { sqliteThreadStore } from './sqlite-threads.mjs';

const conversations = sqliteThreadStore(new DatabaseSync('threads.db'));
```

The [conformance test](../../sdk/typescript/core/test/sqlite-recipe.test.mjs)
exercises this exact implementation against an isolated in-memory database,
including failure recovery and approval retries.

## Shared storage

Choose a [PostgreSQL, D1 or Redis adapter](storage-backends.md). Supply your application's
`withLock` to serialize all writers across instances. Use the entire opaque
key for both storage and locking. Keep ownership from load through model
and tool calls until the final save settles. Always release on failure.
Never retry the callback, which may already have changed a booking.

If you cannot guarantee exclusive access, route turns to one serialized
owner per key. A lease that expires mid-turn lets a stale writer overwrite
a newer snapshot. Enforce idempotency and version checks in the business
service as well.

Run the [store contract tests](../../test/thread-store.ts) on a disposable
database. They check one instance. Then have two workers open the same key.
Verify the second sees the first worker’s committed snapshot and can still
acquire the lock if the first fails.

## JSON storage

[Measure snapshot size](history-internals.md#measure-persisted-history) before setting retention limits.

Return the exact string passed to `save(key, snapshot)` from `load(key)`,
or `undefined` for a missing key. Protect the entire record, including
verbatim text. Delete derived summaries with the source. Never expire
unresolved writes.

For custom readers, check the [v1 schema](../../test/fixtures/thread-snapshot.v1.schema.json),
[portable fixture](../../sdk/typescript/core/test/snapshot.v1.json) and
[acceptance cases](../../sdk/typescript/core/test/snapshot-cases.v1.json).
Preserve ordering, absent fields and command JSON strings. Reject unknown
versions, incomplete exchanges and inconsistent receipts. Migrate a copy
under lock. Never reset a claim.

When encrypting snapshots, keep the trusted absolute `expiresAt` deadline
in Unix milliseconds with the ciphertext. Missing or expired records
return `undefined`. Corrupt records must fail to load.

## Rolling upgrades

Keep the original runtime and tool contract with each unfinished operation.
Record their versions alongside the private snapshot under the same lock.
Route a resume, claim lookup or cancellation to that worker, even during
rollback. If it is unavailable, leave the record intact and reconcile with
the business service. Never turn a routing failure into an empty thread.

Pending approvals store the full preview in `previewJson`. The access key
stores the enabled tool names. Drain older operations on their original
worker before switching formats.

Old checkpoint-enabled workers used a separate storage key with `durable: true`.
Drain those rows before cutover. Migrate completed history under the lock to
the matching enabled-tool key, checking for existing history at that key first.
Legacy `execution` and `access` fields fail validation. Preserve the independent
history summary in `checkpoint`. Retire attachment storage only after all old
decisions and claims are settled.
