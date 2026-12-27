# Migration guide (TypeScript)

**Upgrading from a version with model review?** [Remove the reviewer configuration](../reference/typescript-models.md#migrate-from-model-review) and check how your app confirms changes. A separate `router` can classify questions when you configure three model tiers.

Before upgrading the SDK or changing a tool contract, review the [shared migration steps](../migration.md#switch-environments-safely) for pending operations and storage. This guide covers changes to TypeScript code and data formats by starting version.

Check the installed version from your app's directory.

```sh
npm ls @agent-inside/core @agent-inside/mcp
```

Start at your installed version in the table and work down. For example, if you use 0.5.0, update how you send decisions, then check the storage and recovery changes for 0.6.x.

| Installed version | Main change | What to verify |
| --- | --- | --- |
| [0.2](#migrate-from-02-to-03) | Tool registration and approval | Old approvals never apply to new proposals |
| [0.3.0](#changes-since-030) | Action identity | Saved operations remain identifiable after deployment |
| [0.4.0](#migrate-from-040) | Continuing and restoring conversations | You can reopen the original conversation by thread ID |
| [0.5.0](#migrate-from-050) | Sending decisions and handling errors | You send the ID of the proposal shown to the user |
| [0.6.x](#migrate-from-06x) | Storage and history | Old and new stores are separate, and restoring a conversation displays the last answer only once |
| [0.7.x](#migrate-from-07x) | Action checks and live progress | Verify approvals and stale revisions, then await the final result |

After reviewing the changes for your version, [update your app](#update-your-app) and [verify the migration](#verify-the-migration) with a test booking.

## Migrate from 0.7.x

For actions, [check the approved revision alongside `actionId`](../migration.md#check-approval-separately-from-the-operation-id), [throw `VersionConflictError` before a stale write](../migration.md#report-a-stale-revision-before-writing) and [use strings for large IDs](../migration.md#preserve-numeric-action-inputs).

If you only need the final result, keep using `agent.run()`. The SDK no longer accepts `onProgress`. To display progress, [iterate over events from `agent.stream()`](agent.md#track-the-agent-loop) and await `streamed.result` for the outcome of that same turn.

For [HTTP event streams](../reference/http.md#streaming), read `stage` and optional `description` from the JSON object in each `progress` event. Until all servers are upgraded, also accept a bare string as the stage. The new `tool` and `preview` stages report tool selection and proposal preparation. Clients that only show final answers can ignore `text` and `reset`.

When displaying history from `agent.restore()`, read each message’s `role` and `content` directly. Other fields may contain any JSON value or be absent. If your code expects `Record<string, string>[]`, use `history.map(({ role, content }) => ({ role, content }))`. For test fixtures, use `Restored['history'][number]` as the message type.

Models without streaming support should implement only `doGenerate`. If `doStream` throws, the SDK ends the turn without sending another request.

`restore()` now returns the latest completed reply in `output` even when the question and reply exceed the history limit. When saving a structured answer, the SDK records its format in the opaque thread state. Upgrade all readers of that store before saving structured answers. Older SDKs can reject those threads.

## Migrate from 0.6.x

### Continue conversations with a thread ID

Remove any question and answer pairs your app passes to `agent.run()`. The SDK now reads conversation history exclusively from the stored thread.

- To [continue a conversation](agent.md#run-the-agent), pass `storage` from the first turn onward. On each follow-up, pass the returned `threadId` with the same store.
- For [temporary information](agent.md#give-the-model-information-from-your-app) such as the party size selected on screen, pass `ephemeral` on the turns that need it.

The SDK does not import transcripts from other chat services. Keep those messages in your app and start a new thread for new exchanges.

### Separate old and new snapshots

The current SDK cannot read 0.6.x snapshots, even those without a summary. Recreating a proposal from before the upgrade in the new environment could change the same booking twice. Check the original operation with the old SDK and original storage.

### Update custom storage

The [`ThreadStorage` interface](../reference/typescript-storage.md#load-and-save) now has two asynchronous methods, `load` and `save`. Built-in adapters already implement both.

| Behavior in 0.6.1 | What changed |
| --- | --- |
| `withLock` | The SDK no longer calls this method. Handle concurrent updates in `save`. |
| `load(key)` returned an existing thread as a string | `load(id)` returns a `Thread` or `undefined` if it does not exist. |
| `save(key, data)` replaced a string | `save(id, thread, added)` checks the version and commits the next version atomically. |
| The SDK prefixed keys by default | Custom storage receives the unmodified thread ID. Scope access to the authorized user and resource in the adapter. |

In 0.6.0, the SDK passed the unmodified ID to the same string-based adapter.

For version 0, create the thread only if it does not exist. For any other version, require a match. Commit `version + 1` and return `true` on success. Return `false` only for a conflict. Throw an exception for storage failures.

### Check restored results

Reopen the booking screen and check that the last answer appears only once. The latest restored answer may already be the last message in the history.

| How you restore | What to display |
| --- | --- |
| `agent.restore()` | Render the conversation from `history`. If there is no current result, `status` is `null`. |
| An action's `restore()` method | A valid thread without a current operation returns `null`. |
| [HTTP restore](../reference/http.md#requests) | Both JSON and SSE include history. Check access permissions and review where caches and logs may retain that history. |

[Long conversations](../reference/context.md#long-conversations) may require extra model calls to compress the history.

## Migrate from 0.5.0

### Handle a stopped turn

| Interface | How to handle a stop |
| --- | --- |
| TypeScript | Catch [`AgentError`](../reference/errors.md#when-a-turn-stops) and inspect `reason` and `limitReason` |
| HTTP JSON | Read `error` instead of expecting `failed` or an empty 500 response |
| SSE | Read the reason from the `error` event |

The [HTTP status code](../reference/http.md#http-status-codes) for `max_steps` and `limit` changed from 429 to 422. Remove automatic retries with backoff for these cases. For `max_steps`, narrow the question. For `limit`, check for `limitReason` and review the input size or token budget.

### Send the decision with the action ID

Send the ID of the proposal the user saw and the user's decision in separate fields. If a price change produces a new proposal, show it and collect a new decision for that ID.

| Decision | Previous format | Current format |
| --- | --- | --- |
| Approve | `{ approve: id }` | `{ actionId: id, action: 'approve' }` |
| Reject | `{ reject: id }` | `{ actionId: id, action: 'reject' }` |

When calling `agent.run()` or an action function, include `context` and `storage` in the same object. Scope storage to the user and booking.

### Update the HTTP client and server together

Update both sides of the [HTTP endpoint](../examples/http.md) in one deployment. Send `actionId` and `action` in the body. Legacy decisions return HTTP 400. MCP host callbacks still return a boolean.

## Migrate from 0.4.0

### Replace thread methods with agent calls

Replace `agent.thread()` with [calls to the agent](agent.md#run-the-agent). Remove `storage` from agent construction and pass storage scoped to the authenticated user and resource on each call, including `handle`. You can omit `storage` for a one-off lookup only if no actions are registered. With actions, every call requires storage, including lookups. To continue a conversation even in memory, pass storage and keep the returned `threadId`.

| v0.4.0 | Current SDK |
| --- | --- |
| `agent.thread().run(question)` | `agent.run(question, { context, storage })` |
| `agent.thread({ id }).run(question)` | `agent.run(question, { threadId: id, context, storage })` |
| `thread.resume({ actionId, approved: true })` | `agent.run({ actionId, action: 'approve', context, storage })` |
| `thread.resume({ actionId, approved: false })` | `agent.run({ actionId, action: 'reject', context, storage })` |
| `thread.restore()` | `agent.restore(id, { context, storage })` |

If you use MCP, update `@agent-inside/core` and `@agent-inside/mcp` together.

- Replace `invoke()` with a [direct tool call](README.md#1-call-the-tool-directly).
- Where you used `allowed()` to control visibility, reuse the predicate you pass to `enabled`. You can decide what to display without running the tool.
- The methods `run()`, `handle()`, and `restore()` throw on unknown properties. Replace `token_budget` with `tokenBudget` and `approvalTimeout` with `approvalTimeoutMs`.

### Check stored IDs and HTTP requests

Use SDK-generated UUIDs for follow-up questions. You cannot carry over custom thread IDs. Start a conversation without a thread ID and record the mapping between the returned UUID and your app's ID. Retrieve receipts tied to older IDs in the old environment.

Treat action IDs as opaque strings. They are currently 76 characters long. Use text columns for idempotency keys and receipt IDs, and check length limits in downstream systems. Update every worker that can resume a thread before changing approval timeouts. Older runtimes may reject the duration field.

For [HTTP](../examples/http.md), replace the three decision fields with `actionId` and `action`. Read `status` and `output` and handle SSE `error` events. In turn log filters, replace `resume` with `approve` and `reject`.

## Update your app

Check each place where your app uses an older API.

### Handle results and failures

Replace `finishReason` and `actionStatus` with [`result.status`](../reference/typescript-agent.md#async-agentrun). An answer returns `completed`, a completed write returns `executed`, and a rejected proposal returns `rejected`. Read text, typed answers, and public confirmation messages from `output`.

Check token counts in the [turn logs](../reference/logging.md). Handle `outcome_unknown` as a result and check the original service before retrying the write.

### Call actions directly

Agents now require a model. Replace form proposals that select an action by name with a [direct call from the form](approval.md#request-approval-in-a-form). MCP approval callbacks receive the pending result and trusted context directly. Supply a storage factory scoped to the caller.

Function calls, forms, and MCP each store a single action under a stable tool ID. To [restore a new MCP proposal through the action](../examples/typescript-mcp.md#recover-a-missed-response), pass the server version.

### Separate quotes from approval

Replace `previewInChat` with `preview`. For pricing questions, register a lookup that reuses the price calculation and returns only public fields. Check access to the lookup independently. Register it with MCP only if clients need it.

Treat a quote as a regular lookup. Display a saved change only when the service returns a receipt.

Check the authorized tool names on saved threads. To preserve the list, register the lookup as `preview_<name>` with the same permissions. Keep the action's tool ID and contract version if the operation still means the same thing.

### Read pending proposals

Check `result.status === 'pending'` both on the initial request and when terms change. The SDK removed the `interrupted` finish reason, `result.interrupt`, and `result.preview`. Read `toolId`, `summary`, `changes`, `warnings`, and `expiresAt` directly from the result, then [show the proposal and ask for a decision](approval.md#request-approval-in-chat).

Update [JSON and SSE clients](../reference/http.md#pending-approval) and log filters to handle `pending`. HTTP uses top-level camelCase fields.

### Handle errors in your app

Remove `reconcile` from tool definitions and log filters. Catch exceptions from lookups, previews, approval checks, and writes in the code that calls the action or `agent.run()`. Save the thread ID and `actionId` before approval.

For compatible snapshots, use the original tool registration to restore chat receipts. If storage contains only a claim to execute a write, `restore()` returns `outcome_unknown` without querying the service. [Check the original operation](../reference/errors.md#when-the-outcome-is-unknown) before proposing another change. The SDK will not retry the write.

### Migrate direct previews

Actions require approval by default. Pass scoped `storage` to the function or agent. Only trusted host code may set `preview: false`, and only when the app permits immediate execution. An immediate function call returns the validated business result without saving it to a thread.

Discard outstanding hashes. [Call the function](approval.md#test-what-happens-when-the-price-changes) to display a new proposal. Send the displayed `actionId` through the same channel. Ask for a new decision if the terms change.

## Changes since 0.3.0

### Identify actions across deployments

Give every action that uses `preview` a stable `id`, such as `id: 'booking.update'`. Lookups can omit it. IDs must be unique within the agent or MCP server. Keep existing tool names.

If a saved proposal or a write claimed for execution lacks the original tool ID, the current SDK raises an exception and logs `thread_conflict` when a logger is configured.

### Check input validation

Check schema transformations for agent and MCP actions. Return plain JSON data even if you previously returned class instances.

## Migrate from 0.2 to 0.3

This section starts with the changes introduced in 0.3 and shows how to move 0.2 code to the current SDK. The [list of other changes](#other-changes) describes behavior at the time of the 0.3 release.

### Update the application

Update the [core SDK](README.md) and any [MCP and authentication packages](../examples/typescript-mcp.md) you use together. The published SDK includes the Rust runtime.

Remove `kind: ToolKind.Read` from lookups and specify `outputSchema` for public results. Let TypeScript infer the tool map so it can check action arguments and storage requirements. In NestJS, mount the [HTTP handler](../examples/http.md) on an existing authenticated route.

For MCP, set `enabled` explicitly and recheck permissions in the business service. Before switching issuers, retire the old token endpoint and revoke unused grants and tokens. Obtain fresh authorization for the new resource.

### Migrate model routing

Version 0.3 removed automatic routing. In the current SDK, pass [three models](agent.md#route-questions-by-difficulty) to `model` to route each question.
Specify `router` to choose a separate classification model.

### Keep your Chat Completions endpoint

Reuse your URL, API key, and model ID. Update the connection settings before starting a conversation.

Replace `openAICompatible` from `@agent-inside/core/provider`. Import `createOpenAI` from `@ai-sdk/openai` and pass `createOpenAI({ baseURL, apiKey }).chat(id)` as the [model](agent.md#choose-a-model-for-the-task).

### Migrate writes that require approval

Register changes alongside lookups in `tools`. Every agent action requires a preview. Set the contract `version` on the agent and pass persistent `storage` on every call. Obtain explicit [user approval](approval.md).

Remove `kind: ToolKind.Action` and `approval`. When `result.status === 'pending'`, use `result.actionId` for the decision. Replace `idempotencyKey` with `actionId` during execution and `expectedVersion` with `revision` at commit time.

[Reopen the thread](approval.md#recover-when-no-response-arrives-after-approval) to verify or recover the change. Never apply a 0.2 decision to a 0.3 action.

### Other changes

| Previous behavior | Behavior in 0.3 |
| --- | --- |
| Separate HTTP handlers for chat and resume | [One authenticated endpoint](../examples/http.md) handles questions, decisions, and recovery. |
| Separate authentication or storage of personal tokens | Reuse the host's verified identity or existing OAuth issuer without managing tokens separately. |
| Typed answers and attachments | Pass [files and an output schema](agent.md#attach-images-and-pdfs) per turn and enforce upload limits in the app. |
| Long conversations | [Threads](storage.md#choose-a-storage-format) retain a bounded set of recent exchanges without automatic summarization. |
| Automatic result pagination | Return one page at a time from the business service and declare a cursor on the tool. |
| Dedicated tracing package | Use progress events and reported token counts. No exporter is bundled. |
| Framework and deployment examples | See [serverless NestJS](../../examples/typescript/serverless-nestjs/), plus runnable service, HTTP, SQL, and MCP examples in [tests](../../test) and the [Playground](../../playground). |

See the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0) for legacy integrations.

## Verify the migration

Try the following with a test booking before switching production traffic.

1. [Check availability](tools.md#1-test-without-a-model). For four guests, expect 19:00 and 20:00. For six, expect only 20:00.
2. [Reopen the conversation](agent.md#retrieve-a-conversation). The same user should see the question and answer in order. A different user should have no access.
3. [Change the price before approval](approval.md#ask-again-when-the-price-changes). Approving the $200 proposal should leave the booking unchanged. Approving the new $220 proposal should update it exactly once.
4. [Simulate a missed response after committing the change](approval.md#recover-when-no-response-arrives-after-approval). Verify the original outcome without resending the change.
