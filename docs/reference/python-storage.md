# Storage API reference · Python

## What `restore` returns

Pass the saved `thread_id` with the same scoped `storage` and fresh authenticated `context`. Keep the same registered tool names and contract version. `agent.restore` reads the saved thread without calling the model or executing a tool.

- `history` contains the retained messages in order. Each has a `role` (`user` or `assistant`) and text `content`.
- `status` and the other [result fields](python-agent.md#result) describe the latest saved turn. A pending offer is separate from the messages. The guest’s question is the last message until the offer is resolved.
- If the offer expired or the reply was too large to retain, `status` is `None`. You can still display the retained messages.

## ThreadStorage

The [SDK types](../../sdk/python/agent_inside/_types.py) define two asynchronous methods. Bind each storage instance to the [authorized scope](../python/storage.md#access-control) for the request. The SDK passes the raw thread ID to both methods.

### `load` and `save`

```python
from agent_inside import ThreadStorage, Thread, Message
```

| Async method | Returns when awaited |
| --- | --- |
| `load(thread_id: str, /)` | `Thread \| None` |
| `save(thread_id: str, thread: Thread, added: list[Message], /)` | `bool` |

- `load` returns one committed [thread](#thread-fields) or `None` if the thread does not exist.
- `save` checks the version and writes the thread atomically. At version zero, create only if absent. Otherwise, require the stored version to match. Store `version + 1` and return `True` after commit.
- On a version conflict, write nothing and return `False`. Raise an exception on storage failure.

## Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `message_id`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `message_id`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

## Built-in adapters

Replace `memory_storage()` with one of the adapters below. Keep the same calls to the tool, agent or MCP server.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memory_storage()` |
| Redis or Valkey | [`redis_storage(client, prefix=prefix)`](../../examples/storage/README.md#redis-and-valkey) from `agent_inside.redis` with a `redis.asyncio` client |

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

For a custom snapshot store, follow the same [load and save contract](#load-and-save). Store the entire `Thread` with the incremented version.

[Save a thread and its messages in SQL](../python/storage.md#sql-examples)
