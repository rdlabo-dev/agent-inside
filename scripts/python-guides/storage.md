```python id=storage-memory
from agent_inside import memory_storage

storage = memory_storage()
```

<!-- text=storage-conversation -->
Ask “Can you seat four tonight?” and then “What about six?” in the same conversation, or thread. In the [quick start](../../docs/python/README.md#2-use-the-tool-in-chat), find `main()` and replace the lines from `reply = await agent.run(...)` through `print(reply.output)` with the code below. Keep it inside the `async with` block, indented to the same level as the line that defines `agent`.

```python id=storage-first-request
from uuid import uuid4

new_thread_id = str(uuid4())
# Persist new_thread_id in the user's session before calling the agent.
first = await agent.run("Can you seat four tonight?", storage=storage, new_thread_id=new_thread_id)
```

<!-- text=storage-redis -->
Use [`redis_storage()`](../../examples/storage/README.md#redis-and-valkey) for both Redis and Valkey. Pass a connected asynchronous client (`redis.asyncio`) as `client` and include the authenticated user’s ID in `prefix`.

```diff id=storage-redis
- from agent_inside import memory_storage
+ from agent_inside.redis import redis_storage

- storage = memory_storage()
+ user_id = "U1"  # Authenticated user ID
+ storage = redis_storage(client, prefix=f"user:{user_id}")
```

<!-- text=storage-save -->
| Argument | Value |
| --- | --- |
| `thread_id` | Thread ID `T1` |
| `thread` | The updated execution state and all four messages. The `version` key still holds the previous version, 1 |
| `added` | Messages 3 and 4, “What about six?” and its answer |

<!-- text=storage-sqlite -->
Place [`sqlite_store.py`](../../examples/storage/sqlite_store.py) and [`messages.py`](../../examples/storage/messages.py) next to your application code and import the store as shown below.

```diff id=storage-sqlite
- from agent_inside import memory_storage
+ import sqlite3
+ from sqlite_store import SQLiteStorage

- storage = memory_storage()
+ db = sqlite3.connect("chat.sqlite", autocommit=True)
+ user_id = "U1"  # Authenticated user ID
+ storage = SQLiteStorage(db, user_id)
```

<!-- text=storage-sqlite-owner -->
The `SQLiteStorage` instance reads and writes only rows that match both the user ID and the thread ID.
