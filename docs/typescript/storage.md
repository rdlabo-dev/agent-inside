# Thread storage · TypeScript

Pass `storage` to keep a conversation across requests or [pause for approval](approval.md). For a single read-only question, you can omit it.

## Save a conversation

Start with a [configured agent](agent.md) and your app’s authenticated `context`. Create one in-memory store for this guest and booking.

```ts
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const first = await agent.run('Which times are available for four tonight?', { context, storage })
```

Reuse the same store across calls. Each call to `memoryStorage()` starts empty. Restarting the process loses the data.

## Continue and restore

Keep the returned `threadId`. Pass it to the next question so the agent can tell what “six” refers to. Use `restore()` to reopen the chat without calling the model or executing a tool.

```ts
if (first.threadId) {
  await agent.run('What about six?', { threadId: first.threadId, context, storage })
  const saved = await agent.restore(first.threadId, { context, storage })
  console.log(saved.history)
}
```

After two successful replies, `history` shows both questions and answers in order. For a pending change, the last message is the guest’s question. Display the offer from the [restored result](agent.md#reopen-a-conversation).

## Built-in storage

Keep the same calls to `run` and `restore` when you change stores. Your app supplies and manages any external client.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memoryStorage()` |
| Redis or Valkey | [`redisStorage(client, { prefix })`](../../examples/storage/README.md#redis-and-valkey) from `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(ctx.storage)`](../../examples/storage/README.md#cloudflare-durable-objects) from `@agent-inside/core` |
| Browser demo with IndexedDB | [`webStorage({ prefix })`](../../examples/storage/README.md#browser-demos) from `@agent-inside/core`. Use synthetic data only. |

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

## Access control

Check the caller’s access to the booking on every request, including restore. Your app decides which threads belong to the signed-in guest. Use that scope in the storage prefix or in every database query. Knowing a thread ID does not grant access.

## Custom storage

Implement `ThreadStorage` with your existing repository. In this example, `repository` belongs to your app and already scopes reads and writes to the guest and booking. The SDK passes the raw thread ID.

```ts
import type { ThreadStorage } from '@agent-inside/core'

const storage: ThreadStorage = {
  load: id => repository.find(id),
  save: (id, thread, added) => repository.save(id, thread, added),
}
```

Return the committed `Thread` from `load`, or `undefined` if absent. The third argument to `save`, `added`, contains only new messages in order.

- A key/value store can ignore `added` and replace the whole snapshot.
- A [SQL repository](../../examples/storage/README.md#your-own-repository) can append `added` to an archive and keep the IDs of the active messages for the next load.

## Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `messageId`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `messageId`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The active messages can include originals already covered by [compression](../guides/context.md#long-conversations). Return the same active messages on load. The SDK decides which ones to show or send to the model.

## Concurrent saves

Commit each save independently, even when `added` is empty. For example, a revised offer changes the saved state without adding another copy of the guest’s question.

1. At version zero, insert only if the thread is absent. Otherwise update only if the stored version matches.
2. Commit all data and the incremented version atomically. Return `true` after commit, `false` on conflict and raise an error on storage failure.
3. If a turn stops with `thread_conflict`, restore the thread before deciding what to do next.

Concurrent turns can generate replies or preview actions in parallel. The SDK saves an execution claim before calling an action. Only the caller that commits the claim can proceed. If the outcome is uncertain, [check the business receipt](../guides/recovery.md) before retrying.

The agent’s `version` identifies the tool contract. It changes only when the contract’s meaning changes.
