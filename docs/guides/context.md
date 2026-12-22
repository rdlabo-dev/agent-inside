# Context

A guest asks “How many seats?” while viewing the West venue. The model needs the venue name. Your tool needs the authenticated guest's permissions.

| Field | What to pass | Visible to the model and reviewer? |
| --- | --- | --- |
| `context` | Services and permissions for the current caller | No, unless your tool returns them |
| `ephemeral` | Public facts for this turn, such as the selected venue | Yes |
| `instructions` | Trusted rules such as “Quote in JPY” | Yes |
| `prior` | Previous question and answer pairs for `agent.run` | Yes |

Use the caller’s authorized service as `context`. The [TypeScript](../typescript/mcp.md#share-permissions-across-callers) and [Python](../python/mcp.md#share-permissions-across-callers) examples reuse one permission check across direct calls, chat and MCP.

## TypeScript

```ts
await agent.run('How many seats?', { context, ephemeral: { venue: 'West' } })
```

## Python

In the Python chat example, put this call inside `main()`, in the `async with` block after creating `agent`.

```python
await agent.run("How many seats?", context=context, ephemeral={"venue": "West"})
```

## Conversation history

Use `prior` for app-managed history, for example `[["Dinner?", "How many guests?"]]`. Threads and [HTTP](http.md) manage their own history. Set `context`, `instructions` and `ephemeral` on the server when calling `handle`.

These fields are not saved as conversation history. Replies and proposed calls can repeat information the model saw.

Only questions and final replies carry into later turns. Tool results and cursors do not carry over automatically. The runtime drops oldest pairs first to fit 32 pairs and 16 KiB of serialized history, without summarizing. The latest action receipt is an exception. The runtime can drop its question and keep the receipt even if the serialized history still exceeds 16 KiB. Pending approvals are stored separately. Scope storage to the guest and resource even when the same tools are available. Recheck important facts with the service. Generated text can incorrectly claim success after a read.

## Paging

For a count or total, let the app calculate it. To browse, expose a normal read tool returning `{ items, nextCursor }` through its public result schema. Validate the cursor and access to each page in the app. See the [TypeScript](../../test/agent.mjs) and [Python](../../test/agent.py) examples.

A turn allows five generations. Four page reads leave one generation for an answer if no corrections were needed. The last generation offers only authorized changes. A model that still requests a read or estimate stops with `max_steps` before review or execution. A proposed change can still go through review and preview for human approval. Accumulated evidence can hit `limit` earlier because the serialized runtime command must fit in 16 KiB before prior conversation is attached.

## Limits

Screen data and prior conversation together must fit in 16 KiB. Serialized guidance, including instructions, is limited to 64 KiB. The entire model request, including tool definitions, must also fit in 64 KiB before attachments.

When a turn stops with `limit`, check `result.limitReason` in TypeScript or `result.limit_reason` in Python.

| Reason | What to check |
| --- | --- |
| `request_size` | Keep the question within 16 KiB. The 64 KiB cap applies separately to serialized guidance and to each model request. Trim instructions, history or tool definitions. Page large results. A review or the next generation can exceed the limit even when the first request fits. |
| `token_budget` | Check the configured budget and usage across generation and review. Missing or invalid counts also stop budgeted inference. |
| Absent | Other limits, such as the separate evidence and context caps above, still return `limit` without a reason. |

## Observing calls

Wrap `run`, `resume` and `restore` in the host's tracer. Record the operation, finish reason and reported token count. Use `onProgress` or `on_progress` for generation, review and read events. These events do not time writes or recovery. Keep user data out of traces. Isolate exporter failures inside the observer. A throwing progress callback interrupts the operation.
