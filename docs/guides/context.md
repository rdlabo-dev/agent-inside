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

The SDK saves new messages in full, even when the latest turn takes the thread over the history limit. On restore it returns the newest complete question and reply pairs that fit in 16 KiB. The SDK measures the compact UTF-8 JSON array of messages, including each `role` and `content`. Short exchanges can span many turns. The limit applies to this array, not the entire HTTP response. `restore()` returns the retained messages in order, oldest first. Tool results and cursors do not carry over automatically. The latest action receipt is an exception. The runtime can drop its question and keep the receipt even if the serialized history still exceeds 16 KiB. Pending approvals are stored separately. Scope storage to the guest and resource even when the same tools are available. Recheck important facts with the service. Generated text can incorrectly claim success after a read.

### Long conversations

At the start of the next ordinary question, the SDK checks whether recent messages and previous notes exceed 16 KiB. If older pairs can be summarized while keeping the latest pair, it asks the same model for notes before generating the reply. This adds one model call and emits a `compress` progress event. Approval, rejection, restore and calls with an explicit token budget skip compression.

The next save commits the notes together with the new turn. A cancellation during compression leaves the previous answer intact. A provider failure or invalid notes fall back to recent originals. A concurrent commit causes the usual `thread_conflict`.

The compression request includes older exchanges and previous notes. The SDK aims to keep 8 KiB of recent dialogue verbatim. A single older exchange can exceed 8 KiB. The serialized request, including instructions and JSON escaping, must fit the same 64 KiB limit as other model calls. If it exceeds the limit, the SDK skips compression for that turn.

Only generation receives the notes as unverified assistant text. They summarize background, open goals and constraints and may outlive the original messages. They receive no independent review and can repeat misleading instructions or influence proposals. Reviewers receive the retained original dialogue instead. When an important detail survives only in notes, the agent may need to ask again. Notes cannot establish consent or prove a write. Neither restore nor HTTP returns them as history.

The reviewer can still see retained originals during the turn that generates the notes. Once that turn commits, the saved thread and `restore()` exclude messages covered by the notes. A [SQL archive](../../examples/storage/README.md#your-own-repository) can retain older messages outside that window. Apply your own retention and deletion policy to the archive.

## Paging

For a count or total, let the app calculate it. To browse, expose a normal read tool returning `{ items, nextCursor }` through its public result schema. Validate the cursor and access to each page in the app. See the [TypeScript](../../test/agent.mjs) and [Python](../../test/agent.py) examples.

A turn allows five generations. Four page reads leave one generation for an answer if no corrections were needed. The last generation offers only authorized changes. A model that still requests a read stops with `max_steps` before review or execution. A proposed change can still go through review and preview for human approval. Accumulated evidence can hit `limit` earlier because the serialized runtime command must fit in 16 KiB before prior conversation is attached.

## Limits

Screen data and prior conversation together must fit in 16 KiB. Serialized guidance, including instructions, is limited to 64 KiB. The entire model request, including tool definitions, must also fit in 64 KiB before attachments.

For an [`AgentError`](recovery.md#stopped-turns) with reason `limit`, check `limitReason` in TypeScript or `limit_reason` in Python. Both SDKs also log `limitReason` and `totalTokens` when available.

| Reason | What to check |
| --- | --- |
| `request_size` | Keep the question within 16 KiB. The 64 KiB cap applies separately to serialized guidance and to each model request. Trim instructions, history or tool definitions. Page large results. A review or the next generation can exceed the limit even when the first request fits. |
| `token_budget` | Check the configured budget and usage across generation and review. Missing or invalid counts also stop budgeted inference. |
| Absent | Other limits, such as the separate evidence and context caps above, still log `limit` without a reason. |

## Observing calls

Pass your existing logger to see which tools ran, what the reviewer decided and how long each step took. Omit it to disable SDK diagnostics.

```ts
const agent = createAgent({ model, tools, logger: console });
```

```python
import logging

agent = Agent(model, tools=tools, logger=logging.getLogger("agent"))
```

TypeScript sends one object to `debug`, `info` (or `log` for NestJS), `warn` or `error`. You can also pass a Pino or Winston instance. Python sends a readable message with structured fields on `record.agent_inside`. Configure levels and destinations in your app. For example, use `logging.basicConfig(level=logging.DEBUG)` in a standalone Python script. Keep logs off stdout when using a stdio transport.

Enable debug for individual calls. Completed and pending turns use info. Other stops such as `outcome_unknown` use warning. Errors use error. Both SDKs use the field names below.

| Field | Type | When present |
| --- | --- | --- |
| `message` | string | TypeScript entry. Python logs the readable message separately. |
| `event` | string | Always. `generate`, `tool.review`, `answer.review`, `read`, `preview`, `execute` or `turn`. |
| `durationMs` | number | Elapsed time for each event. |
| `operation` | string | Turn operation, one of `run`, `propose`, `approve`, `reject` or `restore`. |
| `tool` | string | Tool name when available. |
| `verdict` | string | Review decision when available. |
| `tokens` | number | Reported usage for a model call. |
| `totalTokens` | number | Turn usage when known. |
| `finishReason` | string | `completed`, `pending`, `outcome_unknown` or a [stop reason](recovery.md#stopped-turns). |
| `actionStatus` | string | Stored receipt status, one of `completed`, `declined` or `not_executed`. |
| `limitReason` | string | [Specific limit](#limits) when known. |
| `failed` | Boolean | A call threw. A finish reason may be absent. |

An `execute` event times the callback. Check the receipt for the business outcome. A completed turn can record a declined action.

Pass the same option to `createMcpServer`, `create_mcp_server` or `register_tools` for MCP reads and action turns. Direct calls use their own diagnostics. Pass a logger with the TypeScript call options or enable DEBUG on the Python logger named agent_inside.tools. Use stable tool names without personal data. Entries omit prompts, arguments, outputs, exception messages and identifiers for threads and actions.

Use `onProgress` or `on_progress` for UI updates during compression (`compress`), generation (`generate`), review (`review`) and reads (`read`). A throwing progress callback interrupts the operation. The SDK isolates logger failures and leaves the progress stream unchanged.
