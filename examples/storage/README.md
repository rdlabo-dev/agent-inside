# Store a conversation in your app

For a local test, start with [`memoryStorage()`](../../docs/typescript/approval.md#thread-storage) or [`memory_storage()`](../../docs/python/approval.md#thread-storage). Choose a built-in adapter below or copy a SQL example into your app. You supply the connected client and manage its lifetime.

| Where the same thread can run | TypeScript | Python |
| --- | --- | --- |
| Multiple workers on one PostgreSQL primary | [pg](../typescript/serverless-nestjs/src/assistant/postgres.ts) | [asyncpg](postgres_store.py) |
| Multiple workers on one MySQL server | [mysql2](mysql.ts) | [aiomysql](mysql_store.py) |
| Multiple processes sharing a local SQLite file | [node:sqlite](sqlite.ts) | [sqlite3](sqlite_store.py) |
| Multiple workers on one Redis or Valkey primary | [redisStorage](#redis-and-valkey) | [redis_storage](#redis-and-valkey) |
| One Cloudflare Durable Object per scope | [durableStorage](#cloudflare-durable-objects) | — |
| Local browser demo | [webStorage](#browser-demos) | — |

Use a stable, server-assigned `scope` such as a UUID for the authenticated guest and booking together. Check access on every request, including restore. A thread ID or key prefix alone grants no access.

The built-in adapters use `agent-inside:<threadId>` by default. Use a dedicated store per scope or pass a trusted `prefix` when sharing a store. A custom prefix replaces `agent-inside`. An empty string uses raw thread IDs. Use the same prefix for every call, including approvals and restore. To keep keys from the earlier examples, pass `agent-inside:<scope>` as the prefix.

## PostgreSQL

Run [threads.sql](../typescript/serverless-nestjs/threads.sql) once. Install `pg` and its TypeScript declarations or `asyncpg`. Pass the connection URL and the authorized scope. Both examples use the same table, raw thread UUID and advisory lock.

```ts
import { postgres } from './postgres.js'

const storage = postgres(url, scope)
const result = await agent.run(message, { context, storage })
if (result.threadId) {
  const saved = await agent.restore(result.threadId, { context, storage })
  console.log(saved.status)
}
```

```python
from postgres_store import PostgresStorage

storage = PostgresStorage(url, scope)
result = await agent.run(message, context=context, storage=storage)
if result.thread_id is not None:
    saved = await agent.restore(result.thread_id, context=context, storage=storage)
    print(saved.status)
```

## MySQL

Run [mysql.sql](mysql.sql) once. Use `mysqlStorage({ host, user, password, database }, scope)` with `mysql2` or `MySQLStorage(config, scope)` with `aiomysql`. In Python, use the keys `host`, `user`, `password` and `db`. Both examples use the same named lock and table.

If your app uses Drizzle with `mysql2`, keep using Drizzle for the business transaction. Pass the underlying connection settings to `mysqlStorage`. The example opens its own session and does not accept a Drizzle instance or a pool. Keep the business write and receipt together in the app transaction.

Both SQL server examples open a dedicated connection per call and close it to release the lock. Connect directly or use session pooling that preserves the connection and releases locks on disconnect. Each save commits independently so the execution claim is visible before the business write. A lock timeout fails the call. Keep the [business receipt and revision check](../../docs/guides/approval.md#production-checklist) in your app.

## SQLite

Use a dedicated connection to a local file in autocommit mode. Close it when your app shuts down. Both SDKs use a separate SQLite file ending in `.threads-lock` next to the database. This lets each snapshot commit before execution while the turn holds a write lock on the separate file.

All threads in that file share one lock. A competing call fails immediately with `Thread busy`. Use the same file path on one host, with a filesystem that supports SQLite locking. Leave the lock file in place.

```ts
import { DatabaseSync } from 'node:sqlite'
import { sqliteStorage } from './sqlite.js'

const db = new DatabaseSync('conversations.db')
const storage = sqliteStorage(db, scope)
```

```python
import sqlite3
from sqlite_store import SQLiteStorage

db = sqlite3.connect("conversations.db", autocommit=True)
storage = SQLiteStorage(db, scope)
```

## Redis and Valkey

Install the `redis` client for your language. Connect to one writable primary with scripting enabled. Both SDKs ship the same Lua script and use the same keys. Use the Node.js adapter with node-redis or the Python adapter with redis.asyncio.

```ts
import { createClient } from 'redis'
import { redisStorage } from '@agent-inside/core/redis'

const client = createClient({ url })
client.on('error', error => console.error('Redis client error', error.message))
await client.connect()
const storage = redisStorage(client, { prefix: 'booking:' + scope })
```

```python
from redis.asyncio import Redis
from agent_inside.redis import redis_storage

client = Redis.from_url(url)
storage = redis_storage(client, prefix="booking:" + scope)
```

Each turn acquires a 30-second lease on `lock:<snapshot key>` and renews it every 10 seconds. A competing call fails immediately with `Thread busy`. The script checks ownership atomically on every read, write, renewal and release. A worker that loses its lease cannot overwrite a newer snapshot or unlock another worker's turn.

Use a dedicated keyspace with persistent writes and eviction disabled. Reserve the `lock:` namespace for leases. Redis Cluster and failover that loses acknowledged writes are outside its guarantees. Before upgrading, drain workers that still use local locks.

## Handle contention and recovery

After `Thread busy`, wait for the other call to finish and restore the thread. If a lease expires or a connection drops, an external change may already be in progress. Check the [business receipt](../../docs/guides/recovery.md) before retrying. Enforce idempotency by action ID and check the approved revision when committing the change.

## Share a local lock

Use `memoryLock()` or `memory_lock()` only when all callers for a key share one JavaScript isolate or Python event loop. Create it once and reuse it across storage instances. Each factory call creates an independent queue.

## Cloudflare Durable Objects

Route all requests for a scope to the same object and run the agent inside it. Pass the object's storage to the adapter. Wrappers around the same storage object share a per-key queue.

```ts
import { durableStorage } from '@agent-inside/core'

const storage = durableStorage(ctx.storage)
```

This adapter uses Durable Object storage. Workers KV does not provide the required consistency.

## Browser demos

Use `localStorage` across tabs or `sessionStorage` within a tab. Use HTTPS or localhost with Web Locks. Scripts on the origin can edit saved data and duplicating a tab can copy session storage. Use synthetic data and mock actions only.

```ts
import { webStorage } from '@agent-inside/core'

const storage = webStorage(localStorage, { prefix: 'demo:' + scope })
```

## Verify your integration

Start a booking change and restore its thread with the same scope. The pending offer should have the same action ID. A different scope must fail to restore it. Submit the same approval twice concurrently and check that the booking service received only one write. Restore again to see the completed result. See the [PostgreSQL test](../typescript/serverless-nestjs/test/threads.mjs) for a multi-process example.

The [cross-process test](test/approval_race.py) pauses a Python approval immediately after reading the offer and starts a Node process with the same action ID. It checks that only one write occurs and that a later retry returns the receipt. Run it from the repository root after SDK setup.

```sh
PYTHONPATH=test:examples/storage .venv/bin/python examples/storage/test/approval_race.py
```

The default test uses a temporary SQLite database. To test Redis or Valkey, install `redis` for both languages and set `TEST_REDIS_URL` to a disposable test instance. This also tests stale writes and releases after lock ownership changes. The test leaves synthetic snapshots in the test database.
