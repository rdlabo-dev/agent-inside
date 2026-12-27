# Storage (TypeScript)

Reuse the current user’s store from the [quick start](README.md#define-a-tool). If you started here, call `memoryStorage()` once to create it.

```ts id=storage-memory
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
```

Agent Inside saves the conversation history and the agent’s execution state in this store. Assistant messages can also include recent lookup inputs and outputs in `tools`. Limit results to data safe to save and send back to the model. See [what carries over](../reference/context.md#conversation-history).

<!-- text=storage-conversation -->
Ask the [availability agent](README.md#2-use-the-tool-in-chat) “Can you seat four tonight?” and then “What about six?” in the same conversation, or thread.

```ts id=storage-conversation
const messages = ['Can you seat four tonight?', 'What about six?']

let threadId: string | undefined

for (const message of messages) {
  const reply = await agent.run(message, {
    storage,
    threadId,
  })
  threadId = reply.threadId

  if (reply.status === 'completed') {
    console.log(reply.output)
  }
}
```

The agent understands that “What about six?” refers to availability tonight because the store holds the first question and answer.

Each exchange from question to answer is a turn. We’ll use these two turns to see how storage works and how to choose a storage format and a backend for your app.

## Recover a missing first reply

By default the SDK generates a thread ID. If you need to recover the first reply, generate a fresh UUID in your app and save it with the request before sending it. Use scoped storage that survives a restart.

```ts id=storage-first-request
const newThreadId = crypto.randomUUID()
// Persist newThreadId in the user's session before calling the agent.
const first = await agent.run('Can you seat four tonight?', { storage, newThreadId })
```

Use `newThreadId` only for the first question with `run` or `stream`. To continue an existing chat, use `threadId` instead. If the reply is lost, [restore the conversation](agent.md#retrieve-a-conversation) with the saved UUID and the same scoped storage. Check the saved request and its outcome before retrying.

A repeat creation with a saved UUID raises `thread_conflict`. Concurrent requests may both call the model or read tools, but only one can create the thread. A missing record can mean the first request is still running. Check the original operation before sending another change.

## How storage works

The `storage` object passed to `agent.run()` implements [`ThreadStorage`](../reference/typescript-storage.md#threadstorage).

You can switch storage formats and backends without changing how you call `agent.run()` as long as the new store implements the same two methods.

| Async method | What it does | Return value |
| --- | --- | --- |
| `load(id)` | Reads the conversation history and execution state for a thread ID | A `Thread`, or `undefined` if the thread doesn’t exist |
| `save(id, thread, added)` | Saves the thread state and new messages together | `true` on success, `false` on a write conflict |

The SDK calls both methods for you. It saves the first question and answer with `save()`. When the user asks “What about six?”, it calls `load()` to read the same thread, then `save()` to update it after answering.

Each successful save increments the thread version by one. The version is 1 after the first answer and 2 after the second.

Passing a user ID in `context` doesn’t restrict access to threads. Your app must check the user’s permissions and limit which threads they can read and write.

## Choose a storage format

As a conversation grows, the SDK may [summarize older exchanges to compress the history it sends to the model](../reference/context.md#long-conversations). Your chat UI may still need to display the original question, “Can you seat four tonight?”

Choose a format based on whether you need the original messages after compression.

| Format | Unit of storage | After compression |
| --- | --- | --- |
| [Snapshot](#save-thread-snapshots) | One record per thread | Overwriting the snapshot removes the original text of summarized messages |
| [Normalized records](#normalize-threads-and-messages) | Separate records for thread state and individual messages | Appending messages preserves the original text for search |

In both cases, `load()` returns a `Thread`. In SQLite, for example, you can save a snapshot in a single row or normalize the data across multiple tables.

### Save thread snapshots

To continue a conversation, save the execution state and messages together as they appear in the `thread` argument to `save()`. This snapshot captures the entire thread at that point. It already includes the new messages, so you can skip saving `added` separately.

Choose a snapshot store for your environment.

| Function | Backend | Typical use |
| --- | --- | --- |
| [`memoryStorage()`](#store-conversations-in-memory) | Memory | Local development and tests |
| [`redisStorage()`](#store-conversations-in-redis-or-valkey) | Redis / Valkey | Sharing conversations across servers |
| [`durableStorage()`](#store-conversations-in-cloudflare-durable-objects) | Cloudflare Durable Objects | Running an agent inside a Durable Object <!-- feature=storage-durable-objects --> |
| [`webStorage()`](#store-conversations-in-the-browser-with-indexeddb) | IndexedDB | Browser-only demos <!-- feature=storage-indexeddb --> |

#### Store conversations in memory

Each call to `memoryStorage()` creates a new store. To continue a conversation, reuse the same instance for subsequent questions.

In-memory conversations disappear when the process exits. If different processes may handle successive requests, as in a serverless app, use a shared store such as Redis.

#### Store conversations in Redis or Valkey

<!-- text=storage-redis -->
Use [`redisStorage()`](../../examples/storage/README.md#redis-and-valkey) for both Redis and Valkey. Pass a connected client as `client` and include the authenticated user’s ID in `prefix`.

```diff id=storage-redis
- import { memoryStorage } from '@agent-inside/core'
+ import { redisStorage } from '@agent-inside/core/redis'

- const storage = memoryStorage()
+ const userId = 'U1' // Authenticated user ID
+ const storage = redisStorage(client, { prefix: `user:${userId}` })
```

For user U1, the key is `user:U1:<thread ID>`. If server A handles the question about a table for four, server B can answer “What about six?” using the same prefix and thread ID.

Switching stores doesn’t migrate conversations from memory. Check your Redis or Valkey persistence settings if conversations need to survive a restart.

#### Store conversations in Cloudflare Durable Objects

<!-- feature=storage-durable-objects -->

If the agent runs inside a Durable Object, pass the object’s storage to [`durableStorage()`](../../examples/storage/README.md#cloudflare-durable-objects). The first argument to the Durable Object constructor is `ctx`.

```diff id=storage-durable-objects
- import { memoryStorage } from '@agent-inside/core'
+ import { durableStorage } from '@agent-inside/core'

- const storage = memoryStorage()
+ const storage = durableStorage(ctx.storage)
```

For example, if you assign one Durable Object per user, send both “Can you seat four tonight?” and “What about six?” to that user’s object.

`durableStorage()` checks and updates the thread version in a single transaction. Cloudflare Workers KV lacks the consistency guarantees this operation requires.

#### Store conversations in the browser with IndexedDB

<!-- feature=storage-indexeddb -->

Use [`webStorage()`](../../examples/storage/README.md#browser-demos) to keep conversations across page reloads in a browser demo.

```diff id=storage-indexeddb
- import { memoryStorage } from '@agent-inside/core'
+ import { webStorage } from '@agent-inside/core'

- const storage = memoryStorage()
+ const storage = webStorage({ prefix: 'restaurant-demo' })
```

To continue the conversation in another tab, open a page on the same origin in the same browser and use the same prefix and thread ID.

Users can edit data in browser storage. Use fictional bookings and simulate updates in demos.

### Normalize threads and messages

A booking app that lists conversations by user needs different information on each thread than one that groups conversations by booking.

Your app’s requirements and existing data model determine the tables and columns. The SDK leaves that schema to you. Implement `ThreadStorage` against your own tables.

Here’s what the [SQLite example](#sqlite-example) stores after the two turns above. We’ve shortened the thread ID to `T1` and omitted some columns for clarity.

The `agent_inside_threads` table has one row for user U1. The SDK hasn’t compressed the history yet, so `compression` is `NULL`.

| thread_id | user_id | version | compression |
| --- | --- | ---: | --- |
| T1 | U1 | 2 | `NULL` |

The `agent_inside_messages` table has four rows with the same thread ID. The `added_version` column records the thread version in which each message first appeared.

| thread_id | message_id | role | content | added_version |
| --- | ---: | --- | --- | ---: |
| T1 | 1 | user | Can you seat four tonight? | 1 |
| T1 | 2 | assistant | We have tables at 7 pm and 8 pm. | 1 |
| T1 | 3 | user | What about six? | 2 |
| T1 | 4 | assistant | We can seat six at 8 pm. | 2 |

#### Implement `ThreadStorage`

Follow the reads and writes for “What about six?”

`load()` reads the execution state of thread T1 and the messages active at version 1. At this point, the [`Thread`](../reference/typescript-storage.md#thread-fields) contains only messages 1 and 2, the original question and answer.

Once the agent has an answer, the SDK calls `save()` with these arguments.

<!-- text=storage-save -->
| Argument | Value |
| --- | --- |
| `id` | Thread ID `T1` |
| `thread` | The updated execution state and all four messages. The `version` field still holds the previous version, 1 |
| `added` | Messages 3 and 4, “What about six?” and its answer |

Inserting all four messages from `thread.messages` would duplicate the first two message IDs. Increment the thread version to 2 and insert only the two messages in `added` to get the rows shown above.

When compression removes a message from `thread.messages`, record that version in `removed_version`. This lets `load()` exclude the message while your app can still search its original text.

#### Prevent conflicting updates

Suppose two requests read version 1 of the same thread. The first request to save advances the version to 2. The other request still has an update based on version 1.

To prevent stale writes, `save()` must check and update the version and insert the new messages in one transaction.

- Create a thread only if the incoming version is 0 and the thread doesn’t exist yet.
- Update an existing thread only if the stored version matches the incoming version.
- On success, increment the version, commit and return `true`. On conflict, return `false` without writing anything.

In this example, `agent.run()` raises an `AgentError` with `reason` set to `thread_conflict` for the second request. [Check the latest state](agent.md#handle-a-stopped-turn) before deciding what to do next. If the storage backend itself fails, propagate the exception from `save()`.

#### Save even when there are no new messages

A user starts a new conversation with “Change my booking to four guests.” The price rises from $200 to $220 before the first approval, and the user approves the revised proposal. The SDK calls `save()` four times.

| When the SDK saves | Version before | IDs in `thread.messages` | IDs in `added` | Version after |
| --- | ---: | --- | --- | ---: |
| Present the $200 proposal | 0 | [1] | [1] | 1 |
| Present the revised $220 proposal | 1 | [1] | [] | 2 |
| After approval, select a single request to update the booking | 2 | [1] | [] | 3 |
| Record the outcome of the booking update | 3 | [1, 2] | [2] | 4 |

The second and third saves update the thread state and version even though `added` is empty. Skipping either save would lose the revised price or the record of which request can update the booking.

#### SQLite example

The [MySQL](../../examples/storage/mysql.ts) and [PostgreSQL](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) examples implement `load()` and `save()` against application tables. Here’s how to switch to a normalized store using SQLite.

<!-- text=storage-sqlite -->
Place [`sqlite.ts`](../../examples/storage/sqlite.ts) next to your application code and import it as shown below.

```diff id=storage-sqlite
- import { memoryStorage } from '@agent-inside/core'
+ import { DatabaseSync } from 'node:sqlite'
+ import { sqliteStorage } from './sqlite'

- const storage = memoryStorage()
+ const db = new DatabaseSync('chat.sqlite')
+ const userId = 'U1' // Authenticated user ID
+ const storage = sqliteStorage(db, userId)
```

<!-- text=storage-sqlite-owner -->
The store returned by `sqliteStorage()` reads and writes only rows that match both the user ID and the thread ID.

Run the opening example, then call `db.close()`. Reopen the same file, create a store for the same user ID and pass the original thread ID to `load()`. You’ll get all four messages back.

[See how the SQLite example stores threads and messages](../examples/typescript-storage.md)

## Summary

Use a built-in snapshot store to continue a conversation. Normalize threads and messages if you need to search the original messages after compression.

Storage also preserves the agent’s execution state. When you [ask for approval to change a booking](approval.md), the user can close the app and return later to review the saved proposal.
