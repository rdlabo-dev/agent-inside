# Storage adapters (Python)

Each function returns an object that implements the [`ThreadStorage`](python-storage.md#threadstorage) protocol. Pass it as `storage` to `agent.run()` to save the latest snapshot of each thread.

| Storage | Call | Import from |
| --- | --- | --- |
| Memory | [`memory_storage()`](#memory_storage) | `agent_inside` |
| Redis / Valkey | [`redis_storage(client, *, prefix="agent-inside")`](#redis_storage) | `agent_inside.redis` |

## `memory_storage()`

This function takes no arguments. Each call creates an independent store. Reuse the same instance for a user’s conversations within one event loop. Data disappears when the process exits.

```python
from agent_inside import memory_storage

storage = memory_storage()
```

## `redis_storage()`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `client` | Client with an async `eval(script, numkeys, *keys_and_args)` method | Yes | — |
| `prefix` | `str`, keyword only | No | `"agent-inside"` |

Both reads and writes run Lua scripts. Connect a `redis.asyncio` client to a writable primary that allows script execution.

```python
from agent_inside.redis import redis_storage

storage = redis_storage(client, prefix="user:U1")
```

To isolate each user’s threads, derive the prefix from the authenticated identity in your app. Use the same prefix to load the thread again.

| `prefix` argument | Storage key |
| --- | --- |
| Omitted | `agent-inside:<thread ID>` |
| `"user:U1"` | `user:U1:<thread ID>` |
| Empty string `""` | `<thread ID>` |

See the [Redis and Valkey example](../../examples/storage/README.md#redis-and-valkey) for client creation and storage configuration.
