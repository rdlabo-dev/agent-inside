# Storage API reference (Python)

## What `restore` returns

Pass the saved `thread_id` with the same scoped `storage` and fresh authenticated `context`. Keep the same contract version and authorized tool names. A chat without a saved proposal, claimed write or receipt can [resume with additional reads](../migration.md#add-reads-to-a-saved-chat). Start a new chat for a new action. `agent.restore` reads the saved thread without calling the model or executing a tool.

- `history` contains the retained messages in order. Each has a `role` (`user` or `assistant`) and text `content`.
- `status` and the other [result fields](python-agent.md#result) describe the latest saved turn. A pending proposal is separate from the messages. The guest’s question is the last message until the proposal is resolved.
- If the proposal expired or the reply was too large to retain, `status` is `None`. You can still display the retained messages.

## ThreadStorage

The [built-in storage adapters](python-storage-adapters.md) save a snapshot of the entire thread. Custom storage implementations follow the same read and write contract.

The [SDK types](../../sdk/python/agent_inside/_types.py) define two asynchronous methods. Bind each storage instance to the [authorized scope](../python/storage.md#how-storage-works) for the request. The SDK passes the raw thread ID to both methods.

### `load` and `save`

```python
from agent_inside import ThreadStorage, Thread, Message
```

| Async method | Result when awaited |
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
| `messages` | Retain current messages verbatim and in order. Each message has a numeric `message_id`, a `role` of `user` or `assistant` and text `content`. IDs increase within the thread and can have gaps. |
| `compression` | Optional conversation notes. Preserve the opaque JSON object. On `load`, return the object even if its format is unfamiliar. Omit invalid JSON, arrays and scalar values. When `save` omits this field, clear any previous notes. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

Assistant messages can include an optional `tools` array. Each lookup contains `name`, JSON object `input`, validated JSON `output` and, when configured, `tool_id`. Replace the snapshot on each save so expired entries disappear. The `added` archive and restored chat history contain text only. Stores that reconstruct messages from that archive, including the normalized SQL example, lose [lookup context](context.md#conversation-history). To keep only text, omit `tools` when saving messages.

The runtime reads versionless notes as v1. If the notes are malformed, contain unknown fields or use an unsupported version, the runtime ignores the entire object and drops it on the next save. Retained messages, pending approvals, uncertain claims and receipts remain recoverable. Coordinate upgrades because older workers can discard notes from newer workers.

If you share a store with TypeScript, follow the [SQL example](../../examples/storage/messages.py) to map a top-level `message_id` to `messageId` on disk and back on load when present. Discard malformed notes that already contain `message_id` on disk. Preserve all other fields.

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

[Save a thread and its messages in SQL](../python/storage.md#sqlite-example)
