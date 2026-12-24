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

## Your own repository

The SDK passes a raw thread ID and uses the same `Thread` for key/value and SQL storage. Your app chooses the schema and scopes every query. See the [TypeScript](../../docs/typescript/approval.md#thread-storage) and [Python](../../docs/python/approval.md#thread-storage) field lists.

Key/value adapters replace one snapshot. The SQL examples keep original messages by scope, thread and message ID. They append only the new rows.

```ts
const added = thread.messages.filter(m => m.messageId > thread.lastSavedMessageId)
```

```python
added = [m for m in thread["messages"] if m["message_id"] > thread["last_saved_message_id"]]
```

For example, a pending question adds message 1. A revised offer and a claim each advance the version without adding a message. The receipt adds message 2. A standalone function has no chat messages.

The thread row holds opaque state, version, active message IDs and optional compression notes. The notes contain a structured `data` object with `summary` and `goals`. PostgreSQL and MySQL store it as nested JSON. SQLite serializes the compression object once as text. On load, fetch those IDs in order. The last ID gives the saved cursor, or zero for an empty list. The IDs select the exact original messages even after compression or expiry. Older rows stay in the archive. Keep message rows immutable and apply deletion to the entire thread, including its archive. Never reuse a deleted ID.

In one transaction per save, insert at version one for a new thread or update where the version matches, then append new messages. Commit before returning success. Return false only on conflict. Use an uncached primary. A transaction around a whole run could roll back an execution claim after the business write.

| Example | Setup | TypeScript | Python |
| --- | --- | --- | --- |
| PostgreSQL | [threads.sql](../typescript/serverless-nestjs/threads.sql) | `postgres(pool, scope)` | `PostgresStorage(pool, scope)` |
| MySQL | [mysql.sql](mysql.sql) | `mysqlStorage(pool, scope)` | `MySQLStorage(pool, scope)` |
| SQLite | Open a local file in autocommit mode | `sqliteStorage(db, scope)` | `SQLiteStorage(db, scope)` |

Python SQL examples share [messages.py](messages.py). Copy it alongside the chosen adapter. Use a `pg` or `asyncpg` pool for PostgreSQL. For MySQL, use a `mysql2/promise` or `aiomysql` pool with autocommit and `utf8mb4`. Drizzle users can pass the underlying promise client via `db.$client`. SQLite uses `node:sqlite` or Python's `sqlite3` with `autocommit=True`.

The Redis, IndexedDB and Durable Object adapters use `agent-inside:<threadId>` by default. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID. Use the same scope on every request.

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

Each thread is a hash with `state` and `version`. The script checks the version and writes both fields atomically. Use persistent writes and disable eviction. Losing acknowledged claims can allow duplicate execution.

## Handle contention and recovery

Concurrent turns can call the model or preview a tool in parallel. If two approvals read the same offer, only the caller that commits the claim can execute it. A stale save stops with `thread_conflict`. Restore the thread before deciding again. If the connection drops, check the [business receipt](../../docs/guides/recovery.md) before retrying. Enforce idempotency by action ID and check the approved revision when committing the change.

## Cloudflare Durable Objects

Route all requests for a scope to the same object and run the agent inside it. Pass the object's storage to the adapter. Each save compares and updates the version inside a storage transaction.

```ts
import { durableStorage } from '@agent-inside/core'

const storage = durableStorage(ctx.storage)
```

This adapter uses Durable Object storage. Workers KV does not provide the required consistency.

## Browser demos

Use `webStorage()` to keep demo threads across reloads and tabs in the same browser. IndexedDB checks the version and writes the snapshot in one transaction. Scripts on the origin can edit saved data. Use synthetic data and mock actions only.

```ts
import { webStorage } from '@agent-inside/core'

const storage = webStorage({ prefix: 'demo:' + scope })
```

## Verify your integration

Start a booking change and restore its thread with the same scope. The pending offer should have the same action ID. A different scope must fail to restore it. Submit the same approval twice concurrently and check that the booking service received only one write. Restore again to see the completed result. See the [PostgreSQL test](../typescript/serverless-nestjs/test/threads.mjs) for a multi-process example.

The [cross-process test](test/approval_race.py) pauses a Python approval immediately after reading the offer and starts a Node process with the same action ID. It also resumes a Python chat in Node, compresses older turns and restores the result in Python. It checks that only one business write occurs and that a later retry returns the receipt. Run it from the repository root after SDK setup.

```sh
PYTHONPATH=test:examples/storage .venv/bin/python examples/storage/test/approval_race.py
```

The default test uses a temporary SQLite database. For PostgreSQL or MySQL, install both drivers and set `TEST_POSTGRES_URL` or `TEST_MYSQL_URL` to a disposable database. To test Redis or Valkey, install `redis` for both languages and set `TEST_REDIS_URL` to a disposable test instance. The test leaves synthetic snapshots in the test database.
