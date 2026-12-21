# Changelog

## 0.3.0

Use the same tools in chat and MCP. Ask what a change would do, show the
person the exact preview to approve, then check the receipt if the connection
drops. [Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
without a key, or run the [offline examples](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md).

TypeScript reports each charge once through the server-side `usage.recorded` event.
Use `usage.calls` for model details, `trace` for tool outcomes and
`finishReason === 'budget_exceeded'` for a budget stop. The result no longer
duplicates these facts in `usage.entries` and `usage.budgetStopped`.

### Before upgrading from 0.2.0

This release breaks source and storage compatibility. For a new integration,
start with [TypeScript](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/README.md) or
[Python](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/README.md).

1. Stop accepting new writes on the old deployment. Finish or expire pending
   approvals there, including delegated actions. Reconcile uncertain writes
   against business records before retrying. A new thread cannot establish
   whether an old write committed.
2. Keep old snapshots separate. Start new threads in a fresh storage namespace.
   TypeScript v1 snapshots now allow 1,024 Unicode code points per retained
   constraint. Older readers count UTF-16 code units and may reject these
   snapshots. Do not share the new namespace with older builds during
   rollout or rollback. [Plan a rollback](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/history-internals.md#snapshot-compatibility).
   Do not merge partitions by ID or strip owner fields. Authorize each thread
   ID against the current user and resource before every use. Allocate a fresh
   ID when ownership changes. Conversation scope is gone. OAuth scopes still apply.
3. If you use Auth, [migrate credentials](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/sdk/typescript/auth/README.md#moving-an-existing-deployment)
   before switching traffic. Retire the delegation endpoint, revoke old grants
   and personal tokens, rotate the membership credential version and require
   fresh consent. Reissue delegated tokens through the signed-in app.
4. Upgrade the npm packages you use together to 0.3.0 with Node.js 22+.
   Python wheels require standard CPython 3.12+ on Linux x86_64 or arm64,
   macOS arm64 or Windows x86_64. Both SDKs include the Rust runtime.
   Source builds require Rust Edition 2024.

### Keep a conversation and approve a change

Configure `storage` on the agent for durable conversations. For approvals,
use a locking store and set `version` alongside `storage` on the agent. On an unversioned agent, a standalone run keeps no history.
Use one thread handle for follow-ups, including streamed runs. Replace
TypeScript `startThread()` and `resumeThread(id)` with the calls below.
Move `threadId` from SDK runs to the handle. HTTP still accepts thread IDs.

| Task | TypeScript | Python |
| --- | --- | --- |
| Create an agent | `createAgent({ model, tools })` | `Agent(model, tools=tools)` |
| Start a chat | `agent.thread()` | `agent.thread()` |
| Reopen after authorization | `agent.thread({ id })` | `agent.thread(id=key)` |
| Ask a follow-up | `await thread.run(message)` | `await thread.run(message)` |
| Stream progress | `thread.runStreamed(message)` | `thread.run_streamed(message)` |
| Restore a pending decision | `await thread.pending()` | `await thread.pending()` |

Pass trusted context on each invocation. Replace standalone approval callbacks
with an explicit decision through `thread.resume`. A changed execution contract
returns `thread_conflict`. If a write was claimed, retry the **same decision**
to check the receipt. Never start a second write to find out what happened.
[TypeScript approvals](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/confirmation.md) ·
[Python approvals](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/confirmation.md)

### TypeScript

- For server and client results, replace `'interrupt' in turn` with
  `if (turn.interrupt)` or check `turn.finishReason === 'interrupted'`.
  After a decision, check `turn.actionStatus === 'completed'` on the server
  or `turn.meta.actionStatus === 'completed'` on the client before showing a save.

- Keep `createAgent`, `tool`, `ToolKind` and `Tools` at `@agent-inside/core`.
  Import `ToolContext` from `@agent-inside/core/tools` and `Provider` from
  `@agent-inside/core/provider`. Import storage, HTTP helpers, error codes,
  `FinishReason`, `Usage`, `Interrupt` and agent configuration types from
  `@agent-inside/core/server`. Infer action contexts
  and wire responses from the handlers instead of importing `ActionContext`
  and `AgentResponse`. Replace `createStructuredAgent` and
  `createAgentHandler` with `createAgent`. Use `agent.run(message, { output })`
  for typed answers and `agent.handle(request)` for HTTP in place of `handleAgent`. Return
  immediate responses in your application instead of using `immediateReply`. Remove imports from
  `/structured`, `/experimental/*`, `/http`, `/errors` and `/presentation`.
  [Agent API](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/api.md) · [Screen proposals](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/screen.md)
- Pass an AI SDK model directly as `model` instead of `provider: aiSdk(model)`.
  Upgrade to `ai@^7.1.15` and matching providers. For strict peer resolution
  include `@ai-sdk/provider-utils@^5.0.96`. Register app operations with Core `tool()`.
  Hosted tools and the AI SDK-only `{ tool, retain, references }` wrapper
  are rejected. Return only fields safe for model input and history.
  Keep private references in the app. Replace `openAICompatible`, `openRouter(key)` and `vercelGateway(key)`
  with your own [model connection](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/providers/README.md).
  Replace the TypeScript `reviewer` option with `decide` for routing and review and import `decisions` from `@agent-inside/core/ai-sdk`
  in place of `aiSdkDecisions`.
- Direct providers still work without AI SDK. Pass the result of
  `defineProvider({ models, generate })` directly instead of calling it with
  tiers. Declare capabilities for output caps. Supply a model ID or tier map
  to `workersProvider(ai, gatewayId, { models })`. Set `modelInputBytes` on
  the agent and replace Workers `deadlineMs` with per-run `limits.timeoutMs`.
- Replace `createToolCatalog` and `definePermissions` with a tool map and
  `enabled` predicates. Use `satisfies Tools` or `Tools<Context>`. Replace
  `asTool` delegation with application-owned functions. For explicit kinds
  use `ToolKind.Read`, `ToolKind.Proposal` or `ToolKind.Action`.
  Replace `approvedAction` or static `approval: 'required'` with `preview`.
  Keep dynamic approval rules where needed.
- Reads are callable. For [direct actions](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/direct-tools.md),
  import `bindTools` from `@agent-inside/core/tools`. Call named entries such
  as `bindTools({ stock }).stock(input)`. Use `{ preview: true }` to match
  the preview on a direct write. Projected action fields are under `output`.
- Replace `/context`, `/context/schema`, `messageHistory` and browser
  `history.prepare` with [app-owned dialogue or threads](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/context.md).
  Validate client history and keep checkpoints on the server. Use
  `pageToolResult` from `@agent-inside/core/tools` for long documents.
- Remove `@agent-inside/nestjs`. Register your agent and MCP server as
  NestJS providers. [Serverless example](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/examples/typescript/serverless-nestjs/README.md)

### Python

- Read results, usage and pending decisions from the returned turn. The
  package no longer exports `Result`, `Usage` or `Interrupt` by name.

- Replace `openai_compatible` and the `[chat]` extra with
  [`chat(client.chat.completions.create, model=...)`](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/providers/chat-completions.md).
  Install the client separately and manage its credentials, retries, timeouts
  and lifetime. Custom models implement `review` and can implement `classify`.
  Keep `reviewer=` for a separate reviewer. Remove per-run `routing`.
- Register all functions in `tools`. Move writes out of `actions` and mark them
  with `@tool(kind=ToolKind.ACTION)` before registration. Plain functions
  are reads. Use `ToolKind.PROPOSAL` for drafts. Replace bare `dict` return
  annotations with a `TypedDict` or project a supported result.
  [Python tools](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/tools.md)
- Replace `stream` with `run_streamed`, `contract_version` with `version` and
  `approve` with thread decisions. Reserve keyword-only `context` and
  `idempotency_key` for host inputs. Store private action records securely,
  save each change durably and preserve journal cancellation states.
  A `cancelled` record does not prove a person declined.
  [Store examples](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/store-recipes.md)

### HTTP, MCP and access control

- MCP servers now admit 100 visible calls per rolling second per instance
  by default. Set `maxCallsPerSecond` or `max_calls_per_second` to a positive
  safe integer to adjust capacity. In Python, omit the argument instead of
  passing `None`. Keep shared limits at the gateway.
- The TypeScript authenticator rejects malformed Bearer credentials and
  `access_token` URL parameters with HTTP 400 before verification.

- Unversioned `agent.handle(request)` now runs without saving history. Remove
  `threadId: null` and `thread_id=False`. To keep a chat, pass a server-side
  `session` from the first message or supply an authorized `threadId` / `thread_id`
  to continue. Versioned agents still start a stored thread for approvals.
  Replace reads of `X-Thread-Id` with the session ID or `meta.threadId` from
  the successful JSON response or final SSE `reply`. Check approval permissions.
  For separate permissions, use a message-only route and authorize
  `thread.resume` separately. [TypeScript HTTP](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/http.md) ·
  [Python HTTP](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/http.md)
- Use `createAgentClient` from `@agent-inside/core/client` for content negotiation. Rename the TypeScript
  `client.send` option `context` to `body`. Validate extra fields from
  `readAgentRequest(request)` and derive private context on the server.
  Read `meta.actionStatus` for localized decisions. HTTP clients no longer
  receive `meta.checkpoint` or `meta.budget`.
- Declare `enabled` on every MCP tool. Configure rate limiting or enforce it
  upstream. Key TypeScript `toolMetadata` by tool object and Python
  `tool_metadata` by function. Put titles on tools. For legacy clients
  consuming paged arrays, scalars or unions, read `structuredContent.result`.
- Use `preview` for approval-only displays. To allow chat estimates, provide
  `previewInChat: quote` or `preview_in_chat=quote` and check the fields
  are safe to share. Chat estimates inherit action access. Register an
  independent read for different access or for MCP estimates.
- MCP writes require a preview and host approval. Match the exact offer,
  authenticated resource and expiry, then consume the decision atomically.
  In TypeScript implement `consumeApproval({ key, name, input, preview })`.
  Omit it for read-only access. In Python install the `mcp` extra, pass the
  same tools to chat and MCP and set `version`. Supply `consume_approval`
  for one-time approval or use `operation` with a host-issued ID and journal
  to recover writes after a lost response.
  [TypeScript MCP](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/sdk/typescript/mcp/README.md) · [Python MCP](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/mcp.md)
- Pass `createAuth()` directly as `auth` to `createMcpServer`. Build
  `context(grant)` from current membership and selected `resourceIds`.
  Remove Core `/access` and `scopeGrant`. Auth handles scope checks.
  Replace `tokens.issue` with host-controlled `canIssueTokens: true`.
  Token listings omit `principal`, `credentialVersion` and `resource`.
  Move account UI, issuer and storage into the application. For Workers,
  [connect an existing issuer](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/sdk/typescript/auth/README.md#cloudflare-workers)
  with `createAuth({ resource, oauth: cloudflare({ issuer, binding }), authorize })`.

### Limits and observability

- Replace SDK budgets and `maxTokens` / `max_tokens` with the remaining
  allowance for each run in `limits.tokenBudget` or `limits["token_budget"]`.
  Move Python `max_steps` into `limits`. The app owns balances and reservations.
  Remove model rates. Read `result.usage` after each run, including Python
  `result.usage.total_tokens` and `result.usage.cost` in place of top-level fields. Missing charges stay
  unknown. [Usage accounting](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/architecture.md#account-for-usage-across-requests)
- Runs, events and usage records share one run ID. For OpenTelemetry use
  `gen_ai.invoke_agent.duration` and `gen_ai.execute_tool.duration` in seconds
  instead of `agent.duration`. Read token counts from spans instead of
  `agent.tokens`.

[Compare changes](https://github.com/rdlabo-dev/agent-inside/compare/v0.2.0...v0.3.0)

## 0.2.0

### Ask before committing

Register an action once in a permission catalog. Give its preview a separate read grant to let people explore a change in chat or MCP. When both operations are available, the descriptions explain how to request the change directly. [Preview and recovery](https://github.com/rdlabo-dev/agent-inside/pull/223) · [Catalog registration](https://github.com/rdlabo-dev/agent-inside/pull/224)

### Breaking changes

- Define local tools with Core `tool({ kind, ... })` for chat, structured plans and MCP. Direct AI SDK tool registration and the old definition helpers are removed. Catalog entries require every listed permission. See the [migration guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/tool-migration.md) and [#204](https://github.com/rdlabo-dev/agent-inside/pull/204).
- Actions must declare `approval`. Supply a preview for required or dynamic approval. A changed preview requires a fresh decision. Before deploying, drain old approvals, reconcile uncertain writes with their original keys and change `execution.version`. Keep conditional updates and idempotency in your service.
- Pass `model` when registering an agent directly in [TypeScript](https://github.com/rdlabo-dev/agent-inside/pull/211) or [Python](https://github.com/rdlabo-dev/agent-inside/pull/212). Close interrupted Python streams explicitly and handle settlement errors.
- Upgrade Core clients before enabling new approvals. The 0.1.0 client silently drops `changes`, `warnings` and `title`. Keep old clients on the old route until you verify the full approval display, even for untitled actions.
- MCP tool names must match `^[A-Za-z0-9._-]{1,128}$`, including generated preview names. Update callers and permission maps together.
- Check [reviewer routing](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/providers/chat-completions.md#migrating-independent-reviewers). The primary connection now handles classification even with a separate reviewer. The AI SDK entry still takes `provider`.
- Auth now requires matching Core as a peer. Keep NestJS and OpenTelemetry on the same release. Their exported APIs are unchanged.
- For [rolling upgrades](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/execution.md#rolling-upgrades), deploy readers that accept `previewVersion: 1` before enabling new writers. Route unresolved approvals and claims to the original runtime, including during rollback ([#217](https://github.com/rdlabo-dev/agent-inside/pull/217)).
- Workspace grants and delegated tokens now enforce resource restrictions. Review OAuth scopes, step-up handling and MCP tool results against the [updated authorization and MCP behavior](https://github.com/rdlabo-dev/agent-inside/pull/171).

### Installation and runtime

- Upgrade the `@agent-inside` npm packages you use together to 0.2.0. Core includes the Rust turn runtime as WebAssembly. JavaScript consumers need no Rust installation.
- Python wheels target CPython 3.12 on Linux x86_64 (manylinux) and macOS arm64. Install `agent-inside==0.2.0` in a clean environment and import `agent_inside`. The [Python guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/python.md) covers the optional Chat Completions adapter and [versioned approval and write recovery](https://github.com/rdlabo-dev/agent-inside/pull/216). Keep unfinished Python actions on their original journal.
- Use [Chat Completions](https://github.com/rdlabo-dev/agent-inside/pull/195) directly for generation and review. Usage accounting preserves [cached tokens](https://github.com/rdlabo-dev/agent-inside/pull/207) across model operations. Write recovery retains the [approved budget scope](https://github.com/rdlabo-dev/agent-inside/pull/214).

[Compare v0.1.0 and v0.2.0](https://github.com/rdlabo-dev/agent-inside/compare/v0.1.0...v0.2.0)

## 0.1.0

This is the first stable npm release of Agent Inside. Define a tool once and use it in an in-app assistant and an MCP server.

### Choose your packages

- [Core](https://www.npmjs.com/package/@agent-inside/core/v/0.1.0) runs tools, streams replies, tracks usage and supports approval and recovery. Start with `npm install @agent-inside/core@0.1.0`. A custom provider needs neither AI SDK nor Zod.
- [MCP](https://www.npmjs.com/package/@agent-inside/mcp/v/0.1.0) serves shared tools over Streamable HTTP. [Auth](https://www.npmjs.com/package/@agent-inside/auth/v/0.1.0) adds personal access tokens and OAuth integration.
- [OpenTelemetry](https://www.npmjs.com/package/@agent-inside/otel/v/0.1.0) connects execution to your telemetry setup. [NestJS](https://www.npmjs.com/package/@agent-inside/nestjs/v/0.1.0) registers agents and MCP servers for dependency injection.

### Execution and adoption

- A user correction can redirect a lookup during review. Read review considers partial evidence and the meaning of supplied arguments. OpenAI Chat and Responses request a single local tool call when the runtime allows one per step.
- Auth supports configurable personal token lifetimes, including fractional days. The default choices remain 7, 30 and 90 days. The MySQL adapter can record last use and show recently expired personal tokens. History never extends access or changes OAuth lifetimes.
- The runtime returns action receipts directly. Keep permissions and checks for current business state in the host. Use durable execution keys when a write must survive a restart.
- Moving from a source preview or alpha build? Replace local archives with matching 0.1.0 packages. MCP, NestJS and OpenTelemetry require Core 0.1.0. Review [peer dependencies](https://github.com/rdlabo-dev/agent-inside/blob/v0.1.0/docs/README.md#compatibility-before-10) and test stored snapshots and pending approvals before switching traffic. Keep snapshots private and preserve them unchanged.
- The original Serverless NestJS example remains available under [examples/serverless-nestjs](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0/examples/serverless-nestjs).

[Getting started](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0#readme) · [Examples](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0/examples) · [Execution guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.1.0/docs/execution.md) · [Release PR](https://github.com/rdlabo-dev/agent-inside/pull/135) · [Read review](https://github.com/rdlabo-dev/agent-inside/pull/134)
