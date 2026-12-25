# Storage adapters (TypeScript)

Each function returns an object that implements the [`ThreadStorage`](typescript-storage.md#threadstorage) interface. Pass it as `storage` in the second argument to `agent.run()` to save the latest snapshot of each thread.

| Storage | Call | Import from |
| --- | --- | --- |
| Memory | [`memoryStorage()`](#memorystorage) | `@agent-inside/core` |
| Redis / Valkey | [`redisStorage(client, options?)`](#redisstorage) | `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(store, options?)`](#durablestorage) | `@agent-inside/core` |
| IndexedDB | [`webStorage(options?)`](#webstorage) | `@agent-inside/core` |

## Storage keys

The three adapters that use external storage accept an optional `options` object of type `{ prefix?: string }`. It defaults to `{}`.

| `prefix` property | Storage key |
| --- | --- |
| Omitted (defaults to `'agent-inside'`) | `agent-inside:<thread ID>` |
| `'user:U1'` | `user:U1:<thread ID>` |
| Empty string `''` | `<thread ID>` |

To isolate each user’s threads, derive the prefix from the authenticated identity in your app. Use the same prefix to load the thread again.

## `memoryStorage()`

This function takes no arguments. Each call creates a new `Map`. Reuse the same instance for a user’s conversations within one process. Data disappears when the process exits.

## `redisStorage()`

The first argument, `client`, must be a connected `node-redis` client with an `eval(script, { keys, arguments })` method. The optional second argument configures [storage keys](#storage-keys).

```ts
import { redisStorage } from '@agent-inside/core/redis'

const storage = redisStorage(client, { prefix: 'user:U1' })
```

Both reads and writes run Lua scripts. Connect to a writable primary that allows scripts. See the [Redis and Valkey example](../../examples/storage/README.md#redis-and-valkey).

## `durableStorage()`

The first argument, `store`, is required. Inside a Durable Object, pass `ctx.storage` with its `get()` and `transaction()` methods. The optional second argument configures [storage keys](#storage-keys).

```ts
import { durableStorage } from '@agent-inside/core'

const storage = durableStorage(ctx.storage)
```

The adapter checks the version and applies the update in one transaction. Route requests for a given thread to the [same Durable Object](../../examples/storage/README.md#cloudflare-durable-objects).

## `webStorage()`

The optional first argument configures [storage keys](#storage-keys). The adapter uses the `threads` object store in the `agent-inside:threads` IndexedDB database. If IndexedDB is missing, calling the function throws `Error: IndexedDB is unavailable`.

Browser users can read and modify snapshots. Limit this adapter to [demos with synthetic data](../../examples/storage/README.md#browser-demos).
