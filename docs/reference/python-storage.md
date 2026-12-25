# Storage API reference (Python)

## What `restore` returns

Pass the saved `thread_id` with the same scoped `storage` and fresh authenticated `context`. Keep the same registered tool names and contract version. `agent.restore` reads the saved thread without calling the model or executing a tool.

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
| `compression` | Optional notes object or serialized JSON text. Keep portable supported notes in object form so earlier SDKs can read them, and keep opaque artifacts as exact serialized text without decoding or re-encoding that text. In supported format v1 the object form contains the last covered assistant `message_id`, a `summary` and a list of `goals`. Each goal has a `goal` string and a list of `constraints`. Future versions can use different fields. Clear previous notes when absent. |
| `version` | Number of committed saves. On save, this is the expected version before the write, initially zero. |

Versionless compression written by earlier SDK releases remains readable. If the SDK does not support a future compression version or cannot represent an object losslessly across SDKs, it ignores the notes when generating and exposes the artifact as serialized JSON text instead of an object; do not decode or re-encode that text. The SDK treats fractional or exponent notation and integers outside the exact portable integer range as opaque because cross-SDK JSON numbers do not preserve decimal precision in general.

The SDK preserves the opaque artifact across saves while the active history fits the normal retention window and still recovers the retained originals. Beyond that boundary it drops the optional notes and trims the window rather than letting the snapshot grow without a bound. It does not create replacement notes while the artifact is present; debug logs report `skipped_unsupported`. A snapshot that still carries opaque notes is closed to older SDKs that do not preserve them. Those workers fail with `thread_conflict` instead of silently erasing the notes, so upgrade or roll back every worker that can resume the same thread together. Once such a snapshot is committed, a rolled-back worker also cannot inspect that thread's pending approval, uncertain claim or receipt; use a compatible worker with the matching tool contract for recovery. For an interrupted claim, verify the outcome in the authoritative action service before retrying instead of reissuing the action.

The thread’s `version` counts saves independently of the agent’s `version`, which identifies the tool contract.

[Save a thread and its messages in SQL](../python/storage.md#sqlite-example)
