# Thread storage · Python

Pass `storage` to keep a conversation across requests or [pause for approval](approval.md). For a single read-only question, you can omit it.

## Save a conversation

Start with a [configured agent](agent.md) and your app’s authenticated `context`. Create one in-memory store for this guest and booking.

```python
from agent_inside import memory_storage

storage = memory_storage()
first = await agent.run("Which times are available for four tonight?", context=context, storage=storage)
```

Reuse the same store across calls. Each call to `memory_storage()` starts empty. Restarting the process loses the data.

## Continue and restore

Keep the returned `thread_id`. Pass it to the next question so the agent can tell what “six” refers to. Use `restore()` to reopen the chat without calling the model or executing a tool.

```python
if first.thread_id:
    await agent.run("What about six?", thread_id=first.thread_id, context=context, storage=storage)
    saved = await agent.restore(first.thread_id, context=context, storage=storage)
    print(saved.history)
```

After two successful replies, `history` shows both questions and answers in order. For a pending change, the last message is the guest’s question. Display the offer from the [restored result](agent.md#reopen-a-conversation).

## Built-in storage

Keep the same calls to `run` and `restore` when you change stores. Your app supplies and manages any external client.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memory_storage()` |
| Redis or Valkey | [`redis_storage(client, prefix=prefix)`](../../examples/storage/README.md#redis-and-valkey) from `agent_inside.redis` with a `redis.asyncio` client |

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

## Access control

Check the caller’s access to the booking on every request, including restore. Your app decides which threads belong to the signed-in guest. Use that scope in the storage prefix or in every database query. Knowing a thread ID does not grant access.

## Custom storage

Implement `ThreadStorage` with your existing repository. In this example, `repository` belongs to your app and already scopes reads and writes to the guest and booking. The SDK passes the raw thread ID.

```python
class BookingStorage:
    async def load(self, thread_id):
        return await repository.find(thread_id)

    async def save(self, thread_id, thread, added):
        return await repository.save(thread_id, thread, added)

storage = BookingStorage()
```

Return the committed `Thread` from `load`, or `None` if absent. The third argument to `save`, `added`, contains only new messages in order.

- A key/value store can ignore `added` and replace the whole snapshot.
- A [SQL repository](../../examples/storage/README.md#your-own-repository) can append `added` to an archive and keep the IDs of the active messages for the next load.

## Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `message_id`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `message_id`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The active messages can include originals already covered by [compression](../guides/context.md#long-conversations). Return the same active messages on load. The SDK decides which ones to show or send to the model.

## Concurrent saves

Commit each save independently, even when `added` is empty. For example, a revised offer changes the saved state without adding another copy of the guest’s question.

1. At version zero, insert only if the thread is absent. Otherwise update only if the stored version matches.
2. Commit all data and the incremented version atomically. Return `True` after commit, `False` on conflict and raise an error on storage failure.
3. If a turn stops with `thread_conflict`, restore the thread before deciding what to do next.

Concurrent turns can generate replies or preview actions in parallel. The SDK saves an execution claim before calling an action. Only the caller that commits the claim can proceed. If the outcome is uncertain, [check the business receipt](../guides/recovery.md) before retrying.

The agent’s `version` identifies the tool contract. It changes only when the contract’s meaning changes.
