# Migration · TypeScript

Start with your installed version. If you have persisted threads, check the storage change below before switching traffic.

<a id="upgrading-saved-conversations"></a>

## Upgrade from 0.6.x

### Separate old and new snapshots

Use the old SDK and its original storage to finish pending offers and verify uncertain writes. New threads need a separate namespace. The new SDK cannot load old snapshots, even when they contain no compression notes. See [cutover and rollback](../guides/recovery.md#incompatible-storage-formats).

### Update a custom storage implementation

[`ThreadStorage`](../reference/typescript-storage.md#load-and-save) now has two asynchronous methods, `load` and `save`. If you use a built-in adapter, it implements both for you.

| In 0.6.1 | What to change |
| --- | --- |
| `withLock` | The SDK no longer calls this method. Enforce concurrency in `save`. |
| `load(key)` returns a string for an existing thread | `load(id)` returns a `Thread` or `undefined` if absent. |
| `save(key, data)` replaces the string | `save(id, thread, added)` checks the version and commits the next version atomically. |
| The SDK prefixes keys by default | Custom storage receives the raw thread ID. Scope it to the authorized user and resource in your adapter. |

In 0.6.0 the same string adapter received raw IDs.

When the incoming version is zero, create the thread only if absent. Otherwise require a matching version. Commit `version + 1` and return `true` on success. Return `false` only on conflict. A storage failure raises an exception.

### Check what restore returns

Chat restore returns `history` and the latest saved result, including for read-only agents. Check `status` for `null` when no current result is available. Standalone tool restore still returns `null` for a valid thread with no current operation. [HTTP restore](../reference/http.md#requests) also returns prior messages in JSON and SSE. Check conversation access, caching and logging before upgrading.

[Long conversations](../guides/context.md#long-conversations) can trigger an additional model call for compression.

## Upgrade from 0.5.0

### Handle stopped turns

Catch [`AgentError`](../guides/recovery.md#stopped-turns) from `@agent-inside/core`. Use `reason` and `limitReason` for stopped turns. Update HTTP and SSE clients to distinguish `max_steps` from `limit`, read optional `limitReason` and handle `error` in place of `failed` or an empty 500 response. [JSON responses](../reference/http.md#http-status-codes) for `limit` and `max_steps` now use 422 instead of 429. Remove automatic backoff for these stops. Streaming clients still receive an error event.

### Submit a decision with its action ID

Replace `{ approve: id }` and `{ reject: id }` with `{ actionId: id, action: 'approve' }` and `{ actionId: id, action: 'reject' }`. Pass the pair with scoped storage and context to `agent.run` or the action function.

### Update HTTP clients and servers together

Upgrade both sides of the [HTTP endpoint](../guides/http.md) in the same deployment. Send `actionId` and `action` in the request body. Old decision bodies return HTTP 400. The MCP host callback still returns a boolean.

## Upgrade from 0.4.0

### Replace thread methods with agent calls

Replace `agent.thread()` with [agent calls](storage.md#save-and-reopen-a-conversation). Remove `storage` from agent construction. Scope it to the authenticated user and resource on each call, including `handle`. You can omit `storage` for a one-off read only when the agent has no registered actions. An agent with actions requires storage on every call, even for a lookup. To continue even an in-memory conversation, supply storage and keep the returned `threadId`.

| v0.4.0 | Current |
| --- | --- |
| `agent.thread().run(question)` | `agent.run(question, { context, storage })` |
| `agent.thread({ id }).run(question)` | `agent.run(question, { threadId: id, context, storage })` |
| `thread.resume({ actionId, approved: true })` | `agent.run({ actionId, action: 'approve', context, storage })` |
| `thread.resume({ actionId, approved: false })` | `agent.run({ actionId, action: 'reject', context, storage })` |
| `thread.restore()` | `agent.restore(id, { context, storage })` |

Upgrade `@agent-inside/core` and `@agent-inside/mcp` together. Replace `invoke` with a direct tool call. For visibility checks that used `allowed`, reuse the policy you pass to `enabled` without invoking the tool. The SDK checks `enabled` for direct calls, chat and MCP. Check option names on `run`, `handle` and `restore`. Unknown keys such as `token_budget` or `approvalTimeout` now throw. Use `tokenBudget` and `approvalTimeoutMs`.

### Check saved identifiers and HTTP requests

Use the SDK-generated UUID for follow-ups. For a custom ID, recover any receipt or uncertain write on the original deployment, then start a fresh conversation without an ID. Keep the mapping to your application ID in the app.

Action IDs are opaque strings, currently 76 characters long. Use text columns for idempotency keys and receipts and check downstream length limits. Upgrade all workers that can reopen a thread before configuring custom approval deadlines. Older runtimes can reject the duration field.

For [HTTP](../guides/http.md), replace the three-field decision with `actionId` and `action`. Read `status` and `output` and handle the SSE `error` event. In turn log filters, replace `resume` with `approve` and `reject`.

## Update application code

Use this checklist wherever your app still uses the earlier APIs.

### Handle results and failures

Replace `finishReason` and `actionStatus` with [`result.status`](../reference/typescript-agent.md#async-run). A reply is `completed`. A completed write is `executed` and a declined offer is `rejected`. Read text, typed answers and public confirmations from `output`.

Use the [turn log](../guides/context.md#observing-calls) for token counts. Handle `outcome_unknown` as a result and check the original service before retrying a write.

### Call actions directly

Agents now require a model. Replace named form proposals with [calls to the action](approval.md#call-an-action-as-a-function). MCP approval callbacks receive the pending result directly with the trusted context. Supply a storage factory scoped to that caller.

Functions, forms and MCP now store a single action under its stable tool ID. For new MCP offers, [restore through the action](../examples/typescript-mcp.md#recover-a-lost-reply) with the server version.

### Separate estimates from approval

Replace `previewInChat` with `preview`. For price questions, register a read that shares the pricing function and returns only public fields. Check its access independently. Include it in MCP only if those clients should see it.

Estimates follow the ordinary read path. When actions are available, the SDK also reviews each generated answer for false completion claims after a lookup. The reviewer can miss a false claim. Use the completed action receipt to show that a change was saved.

Saved threads check the authorized tool names. To retain the same catalog, register the read as `preview_<name>` with the same permissions. Keep the action’s tool ID and contract version stable when the meaning is unchanged.

### Read pending approvals

Check `result.status === 'pending'` for both the first offer and any changed terms. The former `interrupted` finish reason and the `result.interrupt` and `result.preview` properties are removed. Read `toolId`, `summary`, `changes`, `warnings` and `expiresAt` directly from the result. [Show the offer and collect a decision](approval.md#confirm-or-decline).

Update [JSON and SSE clients](../reference/http.md#waiting-for-approval) and log filters for `pending`. HTTP uses top-level camelCase fields.

### Move error handling into the app

Remove `reconcile` from tool definitions and logging filters. Catch exceptions around the action or `agent.run()` for reads, previews, approval checks and writes. Keep the thread ID and `actionId` before approving.

For compatible snapshots, chat receipts restore with the original registration. For a saved claim without a receipt, `restore()` now returns `outcome_unknown` without querying the service. [Verify the original operation](../guides/recovery.md#verify-the-receipt) before offering another change. The SDK never retries that write.

### Migrate direct previews

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview: false` in trusted host code when the app authorizes immediate execution. Immediate function calls return the validated business result without thread storage.

Discard outstanding hashes. [Call the function](approval.md#call-an-action-as-a-function) to show a fresh offer. Submit the displayed `actionId` through the same path. Repeat confirmation if the terms change.

## Changes since 0.3.0

### Identify actions across deployments

Give every action using `preview` a stable `id`, for example `id: 'booking.update'`. Reads can omit it. All supplied IDs must be unique within an agent or MCP server. Keep the existing tool name.

### Check pending writes before deployment

Before deploying, [check pending approvals and writes](../guides/recovery.md#switch-traffic-safely). If a stored offer or claimed write lacks the original tool ID, the SDK raises an exception. A configured turn logger reports `thread_conflict`. Check the original service by action ID before retrying a write.

### Check input validation

Check schema transforms on agent and MCP actions. Return plain JSON data, including when a transform previously returned a class instance.

## Upgrade from 0.2 to 0.3

[Resolve pending writes and switch storage safely](../guides/recovery.md#switch-traffic-safely) before moving from 0.2.

### Update your app

Upgrade the [core SDK](README.md) and any [MCP or auth packages](../examples/typescript-mcp.md) together. The published SDKs include the Rust runtime.

Remove `kind: ToolKind.Read` from reads. Supply `outputSchema` for the public result. Let TypeScript infer the tool map so it can check action arguments and required storage. For NestJS, mount the [HTTP handler](../guides/http.md) in your existing authenticated route.

Set `enabled` explicitly for MCP. Recheck permissions in the business service. Retire old token endpoints and revoke obsolete grants and tokens before switching issuers. Require fresh authorization for the new resource.

### Migrate model routing

Automatic routing was removed in 0.3 and is available again. Pass [three models](agent.md#route-questions-by-difficulty) as `model` to route each question. Use `reviewer` to check proposals independently of routing.

### Keep a Chat Completions endpoint

Reuse your existing URL, API key and model ID. Change the connection before starting a conversation.

Replace `openAICompatible` from `@agent-inside/core/provider`. Import `createOpenAI` from `@ai-sdk/openai` and pass `createOpenAI({ baseURL, apiKey }).chat(id)` as the [model](agent.md#choose-models).

### Move an approved write

Register changes alongside reads in `tools`. Each agent action needs a preview. Set a contract `version` on the agent and pass durable `storage` on every call. Keep [human approval](../guides/approval.md) explicit.

Remove `kind: ToolKind.Action` and `approval`. When `result.status === 'pending'`, use `result.actionId` for the decision. In execution, `actionId` replaces `idempotencyKey`. Use `revision` in place of `expectedVersion` when committing.

[Reopen the thread](approval.md#confirm-or-decline) to confirm or recover a change. Never replay a 0.2 decision against a 0.3 action.

### Other changes

| Previous experience | 0.3 experience |
| --- | --- |
| Chat and resume HTTP handlers | [One authenticated endpoint](../guides/http.md) for questions, decisions and recovery. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Pass [files and an output schema](agent.md#send-an-image) per turn. Set upload limits in your app. |
| Long-running conversations | [Threads](storage.md#save-and-reopen-a-conversation) retain bounded recent dialogue without automatic summaries. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Dedicated tracing package | Progress callback and reported token usage. No bundled exporter. |
| Framework and deployment examples | [Serverless NestJS](../../examples/typescript/serverless-nestjs/) and runnable service, HTTP, SQL and MCP cases in [test](../../test) and the [Playground](../../playground). |

For earlier integrations, see the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0).
