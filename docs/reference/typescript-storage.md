# Storage API reference (TypeScript)

## What `restore` returns

Pass the saved thread ID as the first argument to `agent.restore()`. In the second argument, provide storage scoped to the original conversation. If the tools need user information, include `context` with current permissions. Keep the same contract version and authorized tool names. A chat without a saved proposal, claimed write or receipt can [resume with additional reads](../migration.md#add-reads-to-a-saved-chat). Start a new chat for a new action.

The `agent.restore()` method reads the saved thread without calling a model or tool.

- `history` contains the retained messages in order. Each has a `role` (`user` or `assistant`) and text `content`.
- `status` and the other [result fields](typescript-agent.md#result) describe the latest saved turn. A pending proposal is separate from the messages. The guest’s question is the last message until the proposal is resolved.
- If the proposal expired, `status` is `null`. You can still display the retained messages.
- A completed reply remains available in `output` even when its question and answer exceed the 16 KiB history limit. In that case, `history` is empty.

## ThreadStorage

The [built-in storage adapters](typescript-storage-adapters.md) save a snapshot of the entire thread. Custom storage implementations follow the same read and write contract.

The [SDK types](../../sdk/typescript/core/src/types.ts) define two asynchronous methods. Bind each storage instance to the [authorized scope](../typescript/storage.md#how-storage-works) for the request. The SDK passes the raw thread ID to both methods.

### `load` and `save`

```ts
import type { ThreadStorage, Thread, Message } from '@agent-inside/core'
```

| Method | Return value |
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
| `messages` | Retain current messages verbatim and in order. Each message has a numeric `messageId`, a `role` of `user` or `assistant` and text `content`. IDs increase within the thread and can have gaps. |
| `compression` | Optional notes object. Supported format v1 contains the last covered assistant `messageId`, `version` 1, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Versionless notes written by earlier SDKs have the same fields without `version`. Return a stored JSON object without interpreting its version. Omit a value that is not valid JSON object data. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

Assistant messages can include an optional `tools` array. Each lookup contains `name`, JSON object `input`, validated JSON `output` and, when configured, `toolId`. Replace the snapshot on each save so expired entries disappear. The `added` archive and restored chat history contain text only. Stores that reconstruct messages from that archive, including the normalized SQL example, lose [lookup context](context.md#conversation-history). To keep only text, omit `tools` when saving messages.

If you normalize `Compression` across tables, store the covered message ID, format version and summary together. Keep the order of `CompressionGoal` rows and each goal’s constraints. Rebuild the lists in that order on load, including empty lists. Replace the notes and child rows in the same transaction as the thread. When `compression` is absent on save, remove the previous notes and their child rows.

The runtime reads versionless notes as v1. Adding fields requires a new format version. If notes are malformed, contain unknown fields or use an unsupported version, the runtime ignores them and drops them on the next save. Retained messages, pending approvals, uncertain claims and receipts remain recoverable. A worker running an older SDK can discard notes from a newer worker, so coordinate upgrades when changing the format.

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

[Save a thread and its messages in SQL](../examples/typescript-storage.md)
