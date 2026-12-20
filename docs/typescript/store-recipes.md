# Implement a conversation store

For a local app, use [SQLite](#sqlite-in-one-nodejs-isolate) or
[test a restart](#test-a-restart) with a file store.
For multiple workers, choose [shared storage](#shared-storage) and
[attach it to your agent](conversations.md#persist-a-conversation).

## SQLite in one Node.js isolate

Copy [sqlite-threads.mjs](../../examples/typescript/sqlite-threads.mjs).
Create one store and pass it to each agent with `agent.threads({ conversations })`. Its queue lives in one instance. A second instance, worker thread
or process opening the same database bypasses that queue.

```js
import { DatabaseSync } from 'node:sqlite';
import { sqliteThreadStore } from './sqlite-threads.mjs';

const conversations = sqliteThreadStore(new DatabaseSync('threads.db'));
```

The [conformance test](../../sdk/typescript/core/test/sqlite-recipe.test.mjs)
exercises this exact implementation against an isolated in-memory database,
including failure recovery and approval retries.

## Test a restart

To test a restart, save this as `resume.mjs` in the repository root.
Run `npm ci`, then `node resume.mjs`.
It creates a private temporary directory and removes it after the demo.

```js
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { fileThreads } from './examples/typescript/file-threads.mjs';
import { tools } from './examples/typescript/support/inventory.mjs';
import { localProvider as provider } from './examples/typescript/support/local-provider.mjs';

const dir = await mkdtemp(join(tmpdir(), 'stock-'));
async function connect() {
  return createAgent({ model: provider.models, decide: provider.decide, tools }).threads({ conversations: await fileThreads(dir) });
}
try {
  const scope = ['local'];
  const thread = (await connect()).thread({ scope });
  const first = await thread.run('red');
  if (first.finishReason !== 'completed') throw new Error(first.finishReason);
  const restarted = await connect();
  const next = await restarted.thread({ id: thread.id, scope }).run('blue');
  console.log(next.finishReason, next.threadId === first.threadId);
} finally {
  await rm(dir, { recursive: true, force: true });
}
```

Expect `completed true`. The [Node file store](../../examples/typescript/file-threads.mjs)
uses atomic file replacement with one writer and a versioned snapshot string.
It stores plaintext. For production, control retention, protect stored data
and coordinate writers across processes.

## Shared storage

The following examples handle persistence. Supply your application's
`withLock` to serialize all writers across instances. Use the entire opaque
key for both storage and locking. Keep ownership from load through model
and tool calls until the final save settles. Always release on failure.
Never retry the callback, which may already have changed a booking.

If you cannot guarantee exclusive access, route turns to one serialized
owner per key. A lease that expires mid-turn lets a stale writer overwrite
a newer snapshot. Enforce idempotency and version checks in the business
service as well.

## PostgreSQL

Use a pool for the statements below. Avoid holding a connection from
that same pool while waiting for the callback to acquire another one.
A pool of one would deadlock.

```sql
CREATE TABLE IF NOT EXISTS agent_threads (
  storage_key TEXT PRIMARY KEY,
  snapshot    TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

```ts
import type { Pool } from 'pg';
import type { ThreadStore } from '@agent-inside/core';

export function postgresThreadStore(pool: Pool, withLock: Required<ThreadStore>['withLock']): ThreadStore {
  return {
    async load(key) {
      const { rows } = await pool.query<{ snapshot: string }>(
        'SELECT snapshot FROM agent_threads WHERE storage_key = $1',
        [key],
      );
      return rows[0]?.snapshot;
    },
    async save(key, snapshot) {
      await pool.query(
        `INSERT INTO agent_threads (storage_key, snapshot, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (storage_key)
         DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = NOW()`,
        [key, snapshot],
      );
    },
    withLock,
  };
}
```

## Cloudflare D1

Run the turn inside the owner responsible for serializing the key, for
example a Durable Object with a per-key queue. An isolate-local queue in
each front-end Worker cannot coordinate the others.

```sql
CREATE TABLE IF NOT EXISTS agent_threads (
  storage_key TEXT PRIMARY KEY,
  snapshot    TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
```

```ts
import type { ThreadStore } from '@agent-inside/core';

export function d1ThreadStore(db: D1Database, withLock: Required<ThreadStore>['withLock']): ThreadStore {
  return {
    async load(key) {
      const row = await db
        .prepare('SELECT snapshot FROM agent_threads WHERE storage_key = ?1')
        .bind(key)
        .first<{ snapshot: string }>();
      return row?.snapshot;
    },
    async save(key, snapshot) {
      await db
        .prepare(
          `INSERT INTO agent_threads (storage_key, snapshot, updated_at)
           VALUES (?1, ?2, ?3)
           ON CONFLICT(storage_key) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at`,
        )
        .bind(key, snapshot, Date.now())
        .run();
    },
    withLock,
  };
}
```

## Redis

Use a separate namespace for snapshots. Keep records at least as long as
pending decisions and recovery receipts can be needed. An expiring Redis
key by itself cannot provide the lock contract.

```ts
import type { Redis } from 'ioredis';
import type { ThreadStore } from '@agent-inside/core';

export function redisThreadStore(redis: Redis, withLock: Required<ThreadStore>['withLock']): ThreadStore {
  return {
    async load(key) {
      return (await redis.get('agent:thread:' + key)) ?? undefined;
    },
    async save(key, snapshot) {
      await redis.set('agent:thread:' + key, snapshot);
    },
    withLock,
  };
}
```

Run [store conformance checks](conversations.md#persist-a-conversation)
on a disposable database. Separately start two independent clients for
the same key and verify that the second loads the first client's committed
snapshot. Repeat with the first client failing during a turn.


## JSON storage

Store the exact string passed to `save(key, snapshot)` and return it unchanged
from `load(key)`. Return `undefined` only for a missing key. Core validates
the version and cross-record links before execution. Authenticate and
encrypt stored data separately. Keep lock and save atomic across workers.

Version 1 uses camelCase JSON, finite numbers, safe integer counters and
Unix milliseconds for deadlines. Treat generated UUIDs as opaque,
case-sensitive strings. The summary boundary is a zero-based decimal
assistant message index. Preserve ordering and each entire tool exchange.
Use
[the portable fixture](../../sdk/typescript/core/test/snapshot.v1.json) for other runtimes.
Reject unknown versions. Migrate a copy under lock using an explicit reader
for its original version before replacing the record. Never reset a claim.

Checkpoints bind the available tool names and access version to the stored
snapshot. Only the original owner can discard a matching unfinished request after
access changes. Discard never restores prior messages or retries an operation.
Older readers reject the optional `access` field. Upgrade readers together and
start fresh conversations when moving to the new storage keys.

The [versioned schema](../../test/fixtures/thread-snapshot.v1.schema.json) describes
the wire shape. The [acceptance cases](../../sdk/typescript/core/test/snapshot-cases.v1.json)
also exercise invariants across fields. A reader must reject incomplete
exchanges, duplicate observation offsets, mismatched history suffixes and
inconsistent write receipts. A pending command stores its original input
and validated arguments as JSON object strings. Preserve those strings
exactly. An absent optional field means no record of that kind. Do not
substitute null. Treat the complete snapshot as private, including any
verbatim user statements in the checkpoint. On deletion, remove derived
memory as well as source rows.

## Rolling upgrades

Keep the original runtime and tool contract with each unfinished operation.
Record their versions alongside the private snapshot under the same lock.
Route a resume, claim lookup or cancellation to that worker, even during
rollback. If it is unavailable, leave the record intact and reconcile with
the business service. Never turn a routing failure into an empty thread.

Pending approvals store the full preview in `previewJson`. The access key
stores the enabled tool names. Drain older operations on their original
worker before switching formats.

After steering, a checkpoint can contain `execution.replayFrom`, the first
index in `facts` eligible for replay (default zero). Older preview readers
reject this field. Upgrade all readers before steering checkpointed runs.
Finish affected runs before rolling back.
