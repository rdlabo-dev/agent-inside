# Store a conversation in your app

For a local test, start with [`memoryStorage()`](../../docs/typescript/approval.md#thread-storage) or [`memory_storage()`](../../docs/python/approval.md#thread-storage). For shared storage, choose an adapter below. You supply the connected client and manage its lifetime.

| Where the same thread can run | TypeScript | Python |
| --- | --- | --- |
| One MySQL primary | [mysqlStorage](#mysql) | [mysql_storage](#mysql) |
| One PostgreSQL primary | [postgresStorage](#postgresql) | [postgres_storage](#postgresql) |
| One local SQLite file | [sqliteStorage](#sqlite) | [sqlite_storage](#sqlite) |
| Multiple workers on one Redis or Valkey primary | [redisStorage](#redis-and-valkey) | [redis_storage](#redis-and-valkey) |
| One Cloudflare Durable Object per scope | [durableStorage](#cloudflare-durable-objects) | — |
| Local browser demo | [webStorage](#browser-demos) | — |

Use a stable, server-assigned `scope` such as a UUID for the authenticated guest and booking together. Check access on every request, including restore. A thread ID or key prefix alone grants no access.

The built-in adapters use `agent-inside:<threadId>` by default. Use a dedicated store per scope or pass a trusted `prefix` when sharing a store. A custom prefix replaces `agent-inside`. An empty string uses raw thread IDs. Use the same prefix for every call, including approvals and restore. To keep keys from the earlier examples, pass `agent-inside:<scope>` as the prefix.

## SQL databases

Apply the migration for your database once. Both SDKs use one row per thread in `agent_inside_threads`. The snapshot contains recent dialogue, compression notes and action state. Keep your own message table if you need a permanent transcript. Only use this storage where the app permits server-side persistence of that content.

Use an uncached primary with autocommit. Each save must be durable before an approved tool runs. Keep the agent outside business transactions and retry callbacks. The adapter uses short statements and renews a 30-second lease every 10 seconds. A competing turn fails with `Thread busy`. Use a prefix and thread ID totaling at most 512 UTF-8 bytes including the separator.

### MySQL

Apply [mysql.sql](mysql.sql). Pass a `mysql2/promise` pool or connection. With Drizzle created from a promise client, pass `db.$client`. Use `utf8mb4` and the default row format.

```ts
import { mysqlStorage } from '@agent-inside/core/mysql'

const storage = mysqlStorage(pool, { prefix: 'booking:' + scope })
const result = await agent.run(message, { context, storage })
```

Pass an `aiomysql` pool created with `autocommit=True, charset="utf8mb4"`.

```python
from agent_inside.mysql import mysql_storage

storage = mysql_storage(pool, prefix="booking:" + scope)
result = await agent.run(message, context=context, storage=storage)
```

### PostgreSQL

Apply [postgres.sql](postgres.sql). Use a `pg` pool or client in TypeScript and an `asyncpg` pool in Python.

```ts
import { postgresStorage } from '@agent-inside/core/postgres'

const storage = postgresStorage(pool, { prefix: 'booking:' + scope })
```

```python
from agent_inside.postgres import postgres_storage

storage = postgres_storage(pool, prefix="booking:" + scope)
```

### SQLite

Apply [sqlite.sql](sqlite.sql). Use a local file on one host for multiple processes. Keep the connection in autocommit mode.

```ts
import { DatabaseSync } from 'node:sqlite'
import { sqliteStorage } from '@agent-inside/core/sqlite'

const db = new DatabaseSync('conversations.db')
const storage = sqliteStorage(db, { prefix: 'booking:' + scope })
```

```python
import sqlite3
from agent_inside.sqlite import sqlite_storage

db = sqlite3.connect("conversations.db", autocommit=True)
storage = sqlite_storage(db, prefix="booking:" + scope)
```

### Moving from the SQL examples

Drain all old workers before switching. The old locks do not coordinate with the new leases. Back up the database and copy the old `id` and `body` from `threads` into the empty new table for MySQL or SQLite. Keep the old `agent-inside:<scope>` prefix. For the [NestJS example](../typescript/serverless-nestjs/src/assistant/postgres.ts), combine the old owner and UUID as `agent-inside:<owner>:<id>` and set the prefix to `agent-inside:<owner>`. Verify a pending offer with `restore` before resuming traffic.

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
PYTHONPATH=test .venv/bin/python examples/storage/test/approval_race.py
```

The default test uses a temporary SQLite database. For MySQL or PostgreSQL, install both drivers listed above and set either `TEST_MYSQL_URL` or `TEST_POSTGRES_URL` to a disposable database. To test Redis or Valkey, install `redis` for both languages and set `TEST_REDIS_URL` to a disposable test instance. This also tests stale writes and releases after lock ownership changes. The test leaves synthetic snapshots in the test database.
