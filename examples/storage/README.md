# Store a conversation in your app

For a local test, start with [`memoryStorage()`](../../docs/typescript/storage.md) or [`memory_storage()`](../../docs/python/storage.md). Choose a built-in adapter below or copy a SQL example into your app. You supply the connected client and manage its lifetime.

The SQL examples share one pair of tables across features. `agent_inside_threads` stores each conversation’s state and `agent_inside_messages` stores its original messages. Your app can map these values to existing tables.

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

Pass the authenticated user ID to the SQL adapter. Check tenant and resource access on every request, including approval and restore. Read the [TypeScript](../../docs/typescript/storage.md#implement-threadstorage) or [Python](../../docs/python/storage.md#implement-threadstorage) guide for the values passed to `save` and the thread to rebuild in `load`.

These examples use an uncached primary. Each thread has a globally unique `thread_id`. The thread row holds the owner’s `user_id`, state, version and optional notes. Messages use `(thread_id, message_id)` as their primary key. Check ownership on the thread before reading or changing its messages. If user IDs are tenant-local, include the tenant in the ownership check. The examples record `added_version` and `removed_version` on each message so both reads see the same committed conversation. Keep original message content immutable and never reuse a deleted thread ID.

PostgreSQL and MySQL keep supported notes as objects in their existing JSON columns. When the SDK returns serialized opaque text, the adapters store it as a JSON string value. Their reads select notes as text so numeric extension fields are not rounded through a floating-point object, then return portable supported notes in the object shape read by earlier SDKs while keeping opaque or non-portable artifacts as exact text. Do not decode that text in app code. SQLite stores serialized notes directly in its text column and applies the same reader-shape rule.

| Example | Setup | TypeScript | Python |
| --- | --- | --- | --- |
| PostgreSQL | [threads.sql](../typescript/serverless-nestjs/threads.sql) | `postgres(pool, userId)` | `PostgresStorage(pool, user_id)` |
| MySQL | [mysql.sql](mysql.sql) | `mysqlStorage(pool, userId)` | `MySQLStorage(pool, user_id)` |
| SQLite | Open a local file in autocommit mode | `sqliteStorage(db, userId)` | `SQLiteStorage(db, user_id)` |

Python SQL examples share [messages.py](messages.py), and the TypeScript MySQL and SQLite examples share [notes.ts](notes.ts). Copy the shared file alongside the chosen adapter. Use a `pg` or `asyncpg` pool for PostgreSQL. For MySQL, use a `mysql2/promise` or `aiomysql` pool with autocommit and `utf8mb4`. Drizzle users can pass the underlying promise client via `db.$client`. SQLite uses `node:sqlite` or Python's `sqlite3` with `autocommit=True`.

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

Concurrent turns can call the model or preview a tool in parallel. If two approvals read the same offer, only the caller that commits the claim can execute it. A stale save stops with `thread_conflict`. Restore the thread before deciding again. If the connection drops, check the [business receipt](../../docs/reference/errors.md#when-the-outcome-is-unknown) before retrying. Enforce idempotency by action ID and check the approved revision when committing the change.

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

Start two chats in one scope. Restore each by its thread ID and check that each contains only its own messages, even when both start at message 1.

Start a booking change and restore its thread with the same scope. The pending offer should have the same action ID. A different scope must fail to restore it. Submit the same approval twice concurrently and check that the booking service received only one write. Restore again to see the completed result. See the [PostgreSQL test](../typescript/serverless-nestjs/test/threads.mjs) for a multi-process example.

The [cross-process test](test/approval_race.py) pauses a Python approval immediately after reading the offer and starts a Node process with the same action ID. It also resumes a Python chat in Node, compresses older turns and restores the result in Python. It checks that only one business write occurs and that a later retry returns the receipt. Run it from the repository root after SDK setup.

```sh
PYTHONPATH=test:examples/storage .venv/bin/python examples/storage/test/approval_race.py
```

The default test uses a temporary SQLite database. For PostgreSQL or MySQL, install both drivers and set `TEST_POSTGRES_URL` or `TEST_MYSQL_URL` to a disposable database. To test Redis or Valkey, install `redis` for both languages and set `TEST_REDIS_URL` to a disposable test instance. The test leaves synthetic snapshots in the test database.
