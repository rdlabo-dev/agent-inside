# Migration · TypeScript

## Scope storage to each request

Remove `storage` from agent construction. Pass it to `run`, `handle` and `restore` after checking the authenticated user and resource. For [follow-ups](agent.md#thread), pass the saved ID and question to `run`. A read-only call with storage now saves history. Omit storage for a one-off read.

Finish pending UUID approvals before upgrading or request fresh offers. Send only `approve` or `reject` with the displayed action ID. The old three-field HTTP decision is rejected. MCP approval callbacks receive the pending result directly with the trusted context.

## Separate estimates from approval

Replace `previewInChat` with `preview`. For price questions, register a read that shares the pricing function and returns only public fields. Check its access independently. Include it in MCP only if those clients should see it.

Estimates now follow the ordinary read path and skip the extra answer review. A model can still claim success after a lookup. Use the completed action receipt to show that a change was saved.

Saved threads check the authorized tool names. To resume existing offers, keep the same names and permissions by registering the read as `preview_<name>` or finish pending offers on the previous version first. Keep the action’s tool ID and contract version stable when the meaning is unchanged.

## Read pending approvals

Check `result.finishReason === 'pending'` for both the first offer and any changed terms. The former `interrupted` finish reason and the `result.interrupt` and `result.preview` properties are removed. Read `toolId`, `summary`, `changes`, `warnings` and `expiresAt` directly from the result. [Show the offer and collect a decision](approval.md#confirm-or-decline).

Update [JSON and SSE clients](../guides/http.md#waiting-for-approval) and log filters for `pending`. HTTP uses top-level camelCase fields.

## Move error handling into the app

Remove `reconcile` from tool definitions and logging filters. Catch tool exceptions in `run()` for reads, previews, approval checks and writes. Keep the thread ID and `actionId` before approving.

Existing saved receipts still restore. For a saved claim without a receipt, `restore()` now returns `outcome_unknown` without querying the service. [Verify the original operation](../guides/recovery.md#verify-the-receipt) before offering another change. The SDK never retries that write.

## Migrate direct previews

Direct action calls now reject `preview: true` and `hash` before executing, even when an option is false or empty. Keep the preview callback on the tool. Simply dropping the options would execute the change immediately.

1. Register the action with a contract `version` and pass durable `storage` to `run`. [Submit the form](approval.md#request-approval-from-a-form) with `run` without a model.
2. Discard outstanding hashes. Show a fresh offer and [submit the decision through `run`](approval.md#confirm-or-decline) with its `actionId` and the guest’s decision. Offers expire after [15 minutes by default](approval.md#set-the-approval-window).
3. Use the public receipt for confirmation. Read any additional details from the authorized service. Ordinary direct calls still return the validated handler result and require no thread storage.

## Changes since 0.3.0

Give every action using `preview` a stable `id`, for example `tool({ ...options, id: 'booking.update' })`. Reads can omit it. All supplied IDs must be unique within an agent or MCP server. Keep the existing tool name.

Before deploying, [check pending approvals and writes](../guides/recovery.md#switch-traffic-safely). If a stored offer or claimed write lacks the original tool ID, resuming returns `thread_conflict`. Check the original service by action ID before retrying a write.

Pass storage on each agent call and configure it when creating the MCP server. Calling the tool directly is optional and executes immediately. A shared handler must account for missing `revision` and `actionId` on [direct calls](approval.md#define-an-action).

Check schema transforms on agent and MCP actions. Return plain JSON data, including when a transform previously returned a class instance.

## Upgrade from 0.2 to 0.3

[Resolve pending writes and switch storage safely](../guides/recovery.md#switch-traffic-safely) before moving from 0.2.

### Update your app

Upgrade the [core SDK](README.md) and any [MCP or auth packages](mcp.md) together. The published SDKs include the Rust runtime.

Remove `kind: ToolKind.Read` from reads. Supply `outputSchema` for the public result. Let TypeScript infer the tool map so it can check action arguments and required storage. For NestJS, mount the [HTTP handler](../guides/http.md) in your existing authenticated route.

Set `enabled` explicitly for MCP. Recheck permissions in the business service. Retire old token endpoints and revoke obsolete grants and tokens before switching issuers. Require fresh authorization for the new resource.

### Keep a Chat Completions endpoint

Reuse your existing URL, API key and model ID. Change the connection before starting a conversation.

Replace `openAICompatible` from `@agent-inside/core/provider`. Install `@ai-sdk/openai`, import `createOpenAI` from `@ai-sdk/openai` and pass `createOpenAI({ baseURL, apiKey }).chat(id)` as the [model](models.md).

### Move an approved write

Register changes alongside reads in `tools`. Each agent action needs a preview. Set a contract `version` on the agent and pass durable `storage` on every call. Keep [human approval](../guides/approval.md) explicit.

Remove `kind: ToolKind.Action` and `approval`. When `result.finishReason === 'pending'`, use `result.actionId` for the decision. In execution, `actionId` replaces `idempotencyKey`. Use `revision` in place of `expectedVersion` when committing.

[Reopen the thread](approval.md#confirm-or-decline) to confirm or recover a change. Never replay a 0.2 decision against a 0.3 action.

### Other changes

| Previous experience | 0.3 experience |
| --- | --- |
| Model selection and separate review services | One model by default. Override review with `reviewer`. For dedicated text review, use `provider.decisionModel(id)`. See [models](models.md#choose-a-separate-reviewer). |
| Chat and resume HTTP handlers | [One authenticated endpoint](../guides/http.md) for questions, decisions and recovery. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Pass [files and an output schema](inputs.md#send-an-image) per turn. Set upload limits in your app. |
| Long-running conversations | [Threads](agent.md#thread) retain bounded recent dialogue without automatic summaries. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Dedicated tracing package | Progress callback and reported token usage. No bundled exporter. |
| Framework and deployment examples | [Serverless NestJS](../../examples/typescript/serverless-nestjs/) and runnable service, HTTP, SQL and MCP cases in [test](../../test) and the [Playground](../../playground). |

For earlier integrations, see the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0).
