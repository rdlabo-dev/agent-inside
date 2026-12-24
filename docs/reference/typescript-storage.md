# Storage API reference · TypeScript

## What `restore` returns

Pass the saved `threadId` with the same scoped `storage` and fresh authenticated `context`. Keep the same registered tool names and contract version. `agent.restore` reads the saved thread without calling the model or executing a tool.

- `history` contains the retained messages in order. Each has a `role` (`user` or `assistant`) and text `content`.
- `status` and the other [result fields](typescript-agent.md#result) describe the latest saved turn. A pending offer is separate from the messages. The guest’s question is the last message until the offer is resolved.
- If the offer expired or the reply was too large to retain, `status` is `null`. You can still display the retained messages.

## ThreadStorage

The [SDK types](../../sdk/typescript/core/src/types.ts) define two asynchronous methods. Bind each storage instance to the [authorized scope](../typescript/storage.md#access-control) for the request. The SDK passes the raw thread ID to both methods.

### `load` and `save`

```ts
import type { ThreadStorage, Thread, Message } from '@agent-inside/core'
```

| Method | Returns |
| --- | --- |
| `load(id: string)` | `Promise<Thread \| undefined>` |
| `save(id: string, thread: Thread, added: Message[])` | `Promise<boolean>` |

- `load` returns one committed [thread](#thread-fields) or `undefined` if the thread does not exist.
- `save` checks the version and writes the thread atomically. At version zero, create only if absent. Otherwise, require the stored version to match. Store `version + 1` and return `true` after commit.
- On a version conflict, write nothing and return `false`. Raise an exception on storage failure.

## Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `messageId`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `messageId`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

## Built-in adapters

Replace `memoryStorage()` with one of the adapters below. Keep the same calls to the tool, agent or MCP server.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memoryStorage()` |
| Redis or Valkey | [`redisStorage(client, { prefix })`](../../examples/storage/README.md#redis-and-valkey) from `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(ctx.storage)`](../../examples/storage/README.md#cloudflare-durable-objects) from `@agent-inside/core` |
| Browser demo with IndexedDB | [`webStorage({ prefix })`](../../examples/storage/README.md#browser-demos) from `@agent-inside/core`. Use synthetic data only. |

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

For a custom snapshot store, follow the same [load and save contract](#load-and-save). Store the entire `Thread` with the incremented version.

[Save a thread and its messages in SQL](../typescript/storage.md#sql-examples)
