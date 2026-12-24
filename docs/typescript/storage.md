# Storage · TypeScript

> **Guest:** A table for four tonight?
>
> **Agent:** We have tables at 7 PM and 8 PM.
>
> **Guest:** What about six?
>
> **Agent:** We have a table at 8 PM.

## Manage a conversation

<a id="save-and-reopen-a-conversation"></a>

### Ask a follow-up question

With your app’s [agent](agent.md#create-a-chat), save the first reply’s thread ID. Pass it back with the same store.

```ts
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const reply = await agent.run('A table for four tonight?', { storage })
if (reply.threadId) {
  const next = await agent.run('What about six?', { storage, threadId: reply.threadId })
  if (next.status === 'completed') console.log(next.output)
}
```

The guest can change the party size without repeating the date or asking for a table again.

### Reopen the chat window

To display the messages without calling the model, restore the thread.

```ts
if (reply.threadId) {
  const saved = await agent.restore(reply.threadId, { storage })
  console.log(saved.history)
}
```

### Start with history your app already has

If the guest asked about four people in your app before you started an SDK thread, pass those earlier question and answer pairs as `prior` on the first run. Leave out `threadId`.

```ts
const seeded = await agent.run('What about six?', {
  storage,
  prior: [['A table for four tonight?', '19:00, 20:00']],
})
```

The SDK uses `prior` for this turn only. It saves the new question and reply without copying the supplied pairs into the thread. Continue with the returned `threadId` and omit `prior`.

### Long conversations

The SDK can summarize older exchanges before the next question. `restore()` returns the retained original messages. If you need the full transcript, archive new messages as you save them. [How compression works](../guides/context.md#long-conversations)

## When to use storage

- For a single question, a read-only agent can run without storage.
- An agent with actions needs storage on every call, even for an availability check.

<a id="access-control"></a>

### Separate users and check access

Your app authenticates the guest, checks access to the booking and selects the storage scope on every request, including restore. For tools that need `context`, pass fresh authenticated context to each call. A thread ID locates a conversation. It grants no access. Use a separate store or key prefix per scope, or include the scope in every SQL query.

For example, your app can assign a stable scope to each combination of tenant, user, feature and resource. Booking 42 and inventory item 42 then have different scopes, even for the same user. Two chats about booking 42 can share a scope because each has its own thread ID.

## Choose a storage format

Choose based on what you need to retrieve. Either format works with SQL or a key-value store.

| Format | What you save | When to use it |
| --- | --- | --- |
| [Snapshot](#snapshot-storage-common-in-key-value-stores) | The current thread as one value | You need to resume a conversation or resolve a pending change. |
| [Normalized](#normalized-storage-common-in-relational-databases) | Thread state and individual messages as separate records | You need to query original messages or retain a complete transcript after compression. |

<a id="snapshot-storage-common-in-key-value-stores"></a>

## Snapshot storage

Each successful save replaces the previous snapshot. Older messages can leave the snapshot as the conversation grows.

### Sharing and persistence

Use `memoryStorage()` for one guest in one process. To deploy the same code, consider where the next request will run.

- A different worker cannot see the first worker’s memory. Use a shared store when requests can reach different instances.
- A restart clears in-memory conversations and pending offers. Use durable storage when they must survive a restart.

If both apply, choose a shared store configured for durability.

### Built-in adapters

Replace `memoryStorage()` with one of the adapters below. Keep the same calls to the tool, agent or MCP server.

| Where you keep threads | Adapter |
| --- | --- |
| One process, for tests and local examples | `memoryStorage()` |
| Redis or Valkey | [`redisStorage(client, { prefix })`](../../examples/storage/README.md#redis-and-valkey) from `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(ctx.storage)`](../../examples/storage/README.md#cloudflare-durable-objects) from `@agent-inside/core` |
| Browser demo with IndexedDB | [`webStorage({ prefix })`](../../examples/storage/README.md#browser-demos) from `@agent-inside/core`. Use synthetic data only. |

### Share threads across workers

Use a connected Redis `client` and a stable `scope` assigned by your server to the authenticated guest and booking. Replace the in-memory store before starting a new conversation.

```ts
import { redisStorage } from '@agent-inside/core/redis'

const storage = redisStorage(client, { prefix: 'booking:' + scope })
```

Start a chat on one worker and restore it on another with the same prefix. A different scope must have no access. Existing in-memory threads stay in the original process.

Persistent adapters default to `agent-inside:<threadId>`. A custom `prefix` replaces `agent-inside`. An empty prefix uses the raw ID.

For a custom snapshot store, follow the same [load and save contract](#load-and-save). Store the entire `Thread` with the incremented version.

<a id="normalized-storage-common-in-relational-databases"></a>

## Normalized storage

Design the tables around your app’s data model and access rules. The SDK requires no particular schema. If your app already links conversations to members and bookings, keep those relationships and reuse your existing tables.

Your `ThreadStorage` implementation maps the SDK’s `Thread` to those records on save and reconstructs it on load. Your app manages connections, transactions and retention. The SDK assigns message IDs, selects active messages and creates [compression notes](../guides/context.md#long-conversations).

### Implement ThreadStorage in your app

The [SDK types](../../sdk/typescript/core/src/types.ts) define two asynchronous methods. Bind each storage instance to the [authorized scope](#separate-users-and-check-access) for the request. The SDK passes the raw thread ID to both methods.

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

### Link an existing conversation

Start the first run without `threadId`. The SDK calls `load` with a new UUID. Return `undefined` if it is absent. On the first successful save, associate the UUID with your app’s conversation. Pass the saved UUID on later calls. Supplying an unknown ID asks the SDK to reopen a missing thread and causes a conflict.

### Thread fields

| Field | What to store |
| --- | --- |
| `state` | Opaque execution state. Preserve the string exactly. |
| `messages` | Active original messages in order. Each has a numeric `messageId`, a `role` of `user` or `assistant`, and text `content`. IDs increase within a thread and can have gaps. |
| `compression` | Optional notes with the last covered assistant `messageId`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

### What changes on each save

`thread` is the complete next snapshot with the previously committed version. `added` contains only the new messages in order. A snapshot store can ignore `added`. With normalized storage, insert only those new messages and update the thread even when `added` is empty.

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

## SQL examples

### Design the tables

The two tables below are one possible design. You can map the same fields to your existing tables. Booking and inventory conversations share both tables in this example.

The thread’s primary key is the globally unique `thread_id` generated by the SDK. Only the thread row stores the owner’s `user_id`. Each message references its thread by `thread_id`, so two conversations can both start at `message_id` 1.

A guest may have several bookings. Check that the thread belongs to the requested booking on every call, including approval and restore. If user IDs are unique only within a tenant, store `tenant_id` on the thread too and check both IDs on every read and update.

| Example table | What the app stores |
| --- | --- |
| `agent_inside_threads` | Primary key `thread_id`. Each row holds `user_id`, `state`, `version` and optional compression notes. |
| `agent_inside_messages` | Primary key `(thread_id, message_id)`. Each row holds the role, content and the versions when the message entered and left the active conversation. |

Use the [setup instructions](../../examples/storage/README.md#your-own-repository) with the example for your database.

| Database | Repository example | Example schema |
| --- | --- | --- |
| PostgreSQL | [pg](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [mysql2](../../examples/storage/mysql.ts) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [node:sqlite](../../examples/storage/sqlite.ts) | Created by the example |

### Store a thread in SQLite

The [SQLite adapter](../../examples/storage/sqlite.ts) associates each thread with an authenticated user. Here `agent` is a table lookup agent and `guest` comes from your app’s authentication layer. The first question may incur model charges.

```ts
import { DatabaseSync } from 'node:sqlite'
import { sqliteStorage } from './sqlite'

const db = new DatabaseSync(':memory:')
const userId = guest.id
const storage = sqliteStorage(db, userId)
const first = await agent.run('Which times are available for four tonight?', { storage })
```

### Save the thread and new messages

After the first reply, the SDK calls `save` with version 0 and two new messages. The SQLite adapter commits these rows in one transaction.

| Table | Rows after the first reply |
| --- | --- |
| `agent_inside_threads` | One row for this user and thread with the SDK’s unchanged `state`, version 1 and null `compression`. |
| `agent_inside_messages` | Two rows with `added_version = 1` and `removed_version = NULL`. Message 1 holds the user’s question and message 2 holds the assistant’s reply. |

For version zero, start a transaction and create the thread. If the ID already exists, roll back and report a conflict.

```sql
INSERT INTO agent_inside_threads (user_id, thread_id, state, version, compression)
VALUES (?, ?, ?, 1, ?)
ON CONFLICT(thread_id) DO NOTHING;
```

Within the same transaction, run this once per message in `added`. Bind the thread ID, message ID, role, original text and new version (1 on the first save).

```sql
INSERT INTO agent_inside_messages
  (thread_id, message_id, role, content, added_version, removed_version)
VALUES (?, ?, ?, ?, ?, NULL);
```

Commit only after every insert succeeds. For each subsequent save, use one transaction.

1. Match the user, thread and [incoming version](#load-and-save). Save the new state and notes and increment the version. Clear old notes if absent.
2. For each previously active message missing from `thread.messages`, set `removed_version` to the new version. Keep the original text.
3. Insert only `added`, setting `added_version` to the new version. Commit all changes together or roll back the transaction.

For an existing SQLite thread, update the row with the version you loaded. Bind the new state, notes (or `NULL`), authenticated user ID, thread ID and incoming version.

```sql
UPDATE agent_inside_threads
SET state = ?, compression = ?, version = version + 1
WHERE user_id = ? AND thread_id = ? AND version = ?;
```

If no row matched, roll back and return `false`. Otherwise, mark messages that left the active set. Bind the new version, the thread ID you just updated and a JSON array of the remaining message IDs, such as `[3,4]`.

```sql
UPDATE agent_inside_messages
SET removed_version = ?
WHERE thread_id = ? AND removed_version IS NULL
  AND message_id NOT IN (SELECT value FROM json_each(?));
```

Insert the new messages using the earlier `INSERT` and commit. If `added` is empty, still commit the thread update.

For example, if version 3 summarizes messages 1 and 2, both rows get `removed_version = 3`. A reader that already fetched version 2 can still finish reading those messages. A reader opening version 3 gets the notes and the remaining originals.

### Load the active messages and thread state

Create a fresh adapter on the same open database. The SDK reads the saved rows without calling the model. Closing this in-memory database discards them.

```ts
if (first.threadId) {
  const reopened = sqliteStorage(db, userId)
  const saved = await agent.restore(first.threadId, { storage: reopened })
  console.log(saved.history)
}
db.close()
```

The history should contain the question and reply in order. Here is how the SQLite example implements `load`.

First, look up the thread by the authenticated user’s ID and the requested thread ID. If the query returns no row, return `undefined` and stop. Otherwise, keep the result as `row`.

```sql
SELECT state, version, compression
FROM agent_inside_threads
WHERE user_id = ? AND thread_id = ?;
```

Next, fetch the messages that were active at the version you just read. Bind the same user ID and thread ID, then pass `row.version` for both version checks. This keeps the messages consistent with the thread even if another request saves a newer version between the two queries.

```sql
SELECT message_id, role, json_quote(content) AS content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ?
  AND added_version <= ?
  AND (removed_version IS NULL OR removed_version > ?)
ORDER BY message_id;
```

The query uses `json_quote` so that Node.js can read the entire message even when it contains a NUL character. Decode the quoted text with `JSON.parse`.

Finally, combine `row` with the ordered messages from the second query (`rows`) to reconstruct the thread. Here is the mapping for the raw column names above. [sqlite.ts](../../examples/storage/sqlite.ts) uses a SQL alias for `messageId` and treats malformed notes as absent.

```ts
const thread = {
  state: row.state,
  version: row.version,
  messages: rows.map(m => ({
    messageId: Number(m.message_id),
    role: m.role,
    content: JSON.parse(m.content),
  })),
  ...(row.compression == null ? {} : { compression: JSON.parse(row.compression) }),
}
```

The availability example above has version 1. The [booking change](#what-changes-on-each-save) also has two messages, but its four saves produce version 4 and a stored receipt. Do not derive the version from the number of messages or reconstruct the receipt from the confirmation text.

After successful compression, `load` returns only original messages after the last summarized message. The examples use the saved versions to select them because older messages can also leave the conversation without a summary. For example, a failed compression can leave a shorter history, and a new request can replace an expired offer.

Your app can query the full archive separately. `agent.restore()` returns the retained conversation and latest result. Apply access checks and deletion policies to both tables.

### Page through archived messages

For a chat history screen, query the archive separately from `load`. Check the guest’s access to the booking on each request. Bind the authenticated user ID, thread ID and the smallest message ID on the current page. For the first page, omit the cursor condition.

```sql
SELECT message_id, role, json_quote(content) AS content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ? AND message_id < ?
ORDER BY message_id DESC
LIMIT 20;
```

Decode the quoted content with `JSON.parse`. Reverse each page for display. The archive includes messages that have left the active thread. Apply the same retention and deletion rules to both tables.

[Storage API](../reference/typescript-storage.md)
