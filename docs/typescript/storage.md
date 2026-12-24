# Thread storage · TypeScript

A thread keeps track of a conversation and any pending change. Pass `storage` to continue a conversation across requests. If the agent has any registered actions, every call needs storage, even a question about availability.

For a direct tool call, reuse the same store from preview to decision. [Quick Start step 4](README.md#4-call-the-tool-directly) shows this without a model or database.

## Save and restore a conversation

A guest asks about a table for four, then asks “What about six?” To answer the second question, the agent needs the first one.

### Save the first question and reply

The [table search agent](agent.md) uses public availability data, so this example needs no `context`. Replace the first call and its output with the following examples. Running the chat example makes paid model requests.

```ts
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const first = await agent.run('Which times are available for four tonight?', { storage })
```

Reuse the same store across calls. Each call to `memoryStorage()` starts empty. Restarting the process loses the data.

### Continue and restore

Keep the returned `threadId`. Pass it to the next question to continue the same conversation. Use `restore()` to reopen the chat without calling the model or executing a tool.

```ts
if (first.threadId) {
  await agent.run('What about six?', { threadId: first.threadId, storage })
  const saved = await agent.restore(first.threadId, { storage })
  console.log(saved.history)
}
```

After two successful replies, `history` shows both questions and answers in order.

If a change is [waiting for approval](approval.md), the last message is the guest’s question. Display the offer from the [restored result](agent.md#reopen-a-conversation).

### Access control

Your app authenticates the guest, checks access to the booking and selects the storage scope on every request, including restore. For tools that need `context`, pass fresh authenticated context to each call. A thread ID locates a conversation. It grants no access. Use a separate store or key prefix per scope, or include the scope in every SQL query.

For example, your app can assign a stable scope to each combination of tenant, user, feature and resource. Booking 42 and inventory item 42 then have different scopes, even for the same user. Two chats about booking 42 can share a scope because each has its own thread ID.

## Choose a storage backend

Choose [key/value storage](#keyvalue-storage) to reopen a thread from one snapshot. Choose [normalized SQL storage](#normalized-sql-storage) to keep original messages for a transcript or reporting, even after they leave the active conversation.

### Key/value storage

The built-in adapters keep the current `Thread` together under one key. The SDK replaces the snapshot on each successful save. This is enough for follow-ups and approvals. Older messages can leave the snapshot as the conversation grows.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memoryStorage()` |
| Redis or Valkey | [`redisStorage(client, { prefix })`](../../examples/storage/README.md#redis-and-valkey) from `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(ctx.storage)`](../../examples/storage/README.md#cloudflare-durable-objects) from `@agent-inside/core` |
| Browser demo with IndexedDB | [`webStorage({ prefix })`](../../examples/storage/README.md#browser-demos) from `@agent-inside/core`. Use synthetic data only. |

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

To use a built-in adapter, replace the in-memory store in the example above and keep the same calls. If you have your own key/value repository, [connect it directly](#connect-your-repository).

### Normalized SQL storage

Booking and inventory conversations can share the same two tables. Your app checks access on each request and chooses a trusted `scope`. Together, `scope` and the thread ID identify one conversation.

The examples use these names in PostgreSQL, MySQL and SQLite.

- `agent_inside_threads` holds one row per conversation, including the IDs of the messages to restore.
- `agent_inside_messages` holds one row per original message.

Your app chooses the table names and schema, manages connections and transactions, and decides how long to keep the archive. The SDK assigns message IDs, selects the active messages and creates [compression notes](../guides/context.md#long-conversations).

For an existing schema, start with [what your repository receives and returns](#connect-your-repository). To try the examples below, follow the [database setup instructions](../../examples/storage/README.md#your-own-repository).

| Database | Repository example | Example schema |
| --- | --- | --- |
| PostgreSQL | [pg](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [mysql2](../../examples/storage/mysql.ts) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [node:sqlite](../../examples/storage/sqlite.ts) | Created by the example |

## Connect your repository

To use your own repository, implement `ThreadStorage`. The SDK calls `load(id)` and `save(id, thread, added)` with the raw thread ID. After checking access, create a storage instance for this request with your app’s repository scoped to the guest and booking.

```ts
import type { ThreadStorage } from '@agent-inside/core'

// BookingRepository is your app's type.
function bookingStorage(repository: BookingRepository): ThreadStorage {
  return {
    load: id => repository.find(id),
    save: (id, thread, added) => repository.save(id, thread, added),
  }
}
```

The same rules apply to key/value stores and SQL databases.

- `load` returns one committed [thread](#thread-fields) or `undefined` if the thread does not exist.
- `save` checks the version and writes the thread atomically. At version zero, create only if absent. Otherwise, require the stored version to match. Store `version + 1` and return `true` after commit.
- On a version conflict, write nothing and return `false`. Raise an exception on storage failure.

### Link an existing conversation

Start the first run without `threadId`. The SDK calls `load` with a new UUID. Return `undefined` if it is absent. On the first successful save, associate the UUID with your app’s conversation. Pass the saved UUID on later calls. Supplying an unknown ID asks the SDK to reopen a missing thread and causes a conflict.

If your app already keeps a transcript, [pass earlier turns as `prior`](agent.md#thread) on the first run. The SDK uses them for that turn only. You can store the whole snapshot on your conversation row if you have no need to archive messages separately.

### Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `messageId`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `messageId`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

### What save receives

`thread` is the complete next snapshot with the previously committed version. `added` contains only the new messages in order. A key/value store can replace the whole thread and ignore `added`. A SQL repository can insert just those new messages.

A guest starts a new chat with “Change my booking to four.” The price rises from $200 to $220 before the first approval. The guest approves the new offer. The SDK calls `save` four times.

| Save | Incoming version | IDs in `thread.messages` | IDs in `added` | Committed version |
| --- | ---: | --- | --- | ---: |
| Show the $200 offer | 0 | [1] | [1] | 1 |
| Show the revised $220 offer | 1 | [1] | [] | 2 |
| Claim execution after approval | 2 | [1] | [] | 3 |
| Record the receipt | 3 | [1, 2] | [2] | 4 |

The table shows IDs for brevity. Both arrays contain complete message objects. On the final save, `added` contains only the confirmation.

```json
[{"messageId": 2, "role": "assistant", "content": "Your booking has been updated to 4 guests. The total is $220."}]
```

A revised offer updates the execution state even when `added` is empty. A standalone tool call has no chat messages.

### Concurrent saves

Concurrent turns can generate replies or preview actions in parallel. Before executing an approved change, the SDK records that execution has been claimed. Only the caller that commits this save can run the tool. A transaction around the entire run could roll back that claim after the booking has changed.

If a turn stops with `thread_conflict`, restore the thread before deciding what to do next. If the outcome is uncertain, [check the business receipt](../guides/recovery.md) before retrying.

## Map a thread to SQL rows

Commit each save in its own transaction. The [SQL examples](#normalized-sql-storage) use two tables. You can map the same values to your existing tables.

### Save the thread and new messages

1. Match the scope, thread ID and incoming `version`. Follow the [version check](#connect-your-repository) above.
2. In the thread row, store `state` unchanged, the IDs of all active messages in order as `active_ids`, the optional `compression` object and `version + 1`. Clear old notes when the field is absent.
3. Insert only `added` into the message table. Key each row by scope, thread ID and `messageId`. Preserve `role` and `content` exactly.
4. Commit both changes together or roll back both.

### Load the active messages and thread state

For an existing thread, read its active message rows in ID order and rebuild a `Thread`. In the example below, `row` is the thread row and `rows` contains exactly the messages listed in `active_ids`. Decode JSON columns and map field names to the SDK format first.

```ts
import type { Thread } from '@agent-inside/core'

const thread: Thread = {
  state: row.state,
  version: row.version,
  messages: rows.map(m => ({
    messageId: Number(m.message_id),
    role: m.role,
    content: m.content,
  })),
  ...(row.compression != null && { compression: row.compression }),
}
```

After the [booking change](#what-save-receives), return version 4 with messages 1 and 2 and the saved receipt state. Do not derive the version from the number of messages or reconstruct the receipt from the confirmation text.

For a longer chat, the archive might hold IDs 1–6 while `active_ids` contains only 3–6. Return messages 3–6 together with the saved notes. The compression boundary alone cannot select this list because some active originals can already be summarized. IDs can also have gaps.

The SQL examples use `active_ids` to select rows. The SDK checks the returned message IDs and roles against `state` and rejects the snapshot if a required message is missing. Keep `state` intact and surface the error to your app.

Your app can query the full archive separately. `agent.restore()` returns the retained conversation and latest result. Apply access checks and deletion policies to both tables.
