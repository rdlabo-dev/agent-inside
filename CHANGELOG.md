# Changelog

## Unreleased

- **Breaking conversation change in both SDKs.** To continue a conversation, open an authorized thread with `agent.thread({ id })` in TypeScript or `agent.thread(id=key)` in Python. Use that thread for runs, streamed runs, `pending` and `resume`. Agent runs no longer accept `threadId` or `thread_id`. HTTP handlers still accept these options.

- TypeScript `client.send` accepts `File` and `Blob` attachments directly. Keep passing `mediaType` for untyped blobs and raw bytes.

- **Breaking Auth change.** `auth.tokens.list()` omits `principal`, `credentialVersion` and `resource`. Use the signed-in owner and configured resource to identify the list. Custom `ResourceAuth` implementations must apply scopes when building `context` and omit top-level `scopes`.

- **Breaking TypeScript change.** Runs, events and usage records share one run ID. The SDK no longer exports `ExecutionConfig`. Infer the agent type from `createAgent` or use `{ version: string }` as the second type argument of `Agent` or `Thread`. Use `{ readonly version: string; readonly ttlMs?: number }` for standalone approval settings and `AgentStorage` when including the store.

- **Breaking TypeScript provider change.** Replace `provider(provider.models)` with `provider`. Choose tiers at construction. For custom providers, pass an object with `models`, `decide` and `transport` to `createAgent({ model: provider })`.

- **Breaking TypeScript tool change.** Check for a `preview` method instead of reading `hasPreview`. Reads and previews without a schema or context accept an omitted input.

- **Breaking options change.** Pass `modelInputBytes` to `createAgent` for all connections. Direct `resume` rejects `instructions` and `ephemeral`. MCP `register` rejects HTTP-only `challenge`. Python approvals accept shared generation limits without requiring a generation call.

- **Breaking Python change.** Open conversations with `agent.thread(id=key)`. The standalone `Thread` constructor is no longer exported.
- **Breaking Workers type change.** `workersProvider` returns a `DirectProvider<string>`. The factory no longer exposes `supportsMaxOutputTokens`. Keep passing `limits.maxOutputTokens` to runs. Workers still enforces the cap.
- Override a provider's decisions per agent with `createAgent({ model, tools, decide })` or select a separate Python reviewer with `Agent(model, tools=tools, reviewer=reviewer)`. Single-model Workers skip unnecessary difficulty calls and retain operation reviews.
- Cloudflare accepts application identifiers in `props.principal`. Keep the verified user ID separate.

- **Breaking Cloudflare auth change.** Replace `cloudflare({ resource, issuer, binding, authorize })` with `createAuth({ resource, oauth: cloudflare({ issuer, binding }), authorize })`. Add `storage` to accept personal tokens alongside OAuth. See the [Worker example](sdk/typescript/auth/README.md#cloudflare-workers).

- **Breaking tool change.** For chat quotes, replace `preview: quote, previewInChat: true` with `previewInChat: quote` or use `preview_in_chat=quote` in Python. Keep `preview` alone for approval-only displays. Remove explicit `preview_in_chat=False` in Python.
- TypeScript reads returned by `tool()` are directly callable. Keep `bindTools` for named actions and adapter metadata.

- **Breaking SDK change.** Replace `.threads()` with `createAgent({ model, tools, storage: conversations })` or `Agent(model, tools=tools, storage=store)`. For approvals, pass `version` alongside `storage` in both SDKs. Move any TypeScript `ttlMs` alongside them. Reuse one agent per store.

- Restore an approval screen with `thread.pending()` in both SDKs. A claimed write returns an unresolved marker. Retry the exact approval to check its receipt.
- TypeScript actions with a preview and no approval override infer required `expectedVersion` and `idempotencyKey`. Python actions can request both keyword-only arguments.
- **Breaking MCP and Auth change.** Update TypeScript `consumeApproval(name, input, preview)` to `consumeApproval({ key, name, input, preview })`. Change Python `consume_approval(request, name, args, preview)` to `consume_approval(request, offer)`. Both adapters supply a matching key for the versioned offer. Keep the authenticated resource binding, expiry and atomic one-time consumption in the app.
- **Breaking thread migration (both SDKs).** Remove conversation `scope`, use `Agent` instead of `ScopedAgent` or `StoredAgent` and change Python stores to `store(thread_id)`. Authorize the thread ID against the current session and resource before every use, including resume, recovery and discard. Issue a fresh ID when ownership changes. Drain pending approvals and reconcile outstanding writes on the old deployment first. Start new threads in a fresh store namespace. Do not strip owner fields or merge old partitions by ID. OAuth scopes are unchanged.
- Python actions can receive a keyword-only `idempotency_key` and declare `reconcile`. Rename any model input named `idempotency_key` before upgrading. Without a separate journal the locked row now persists the private action record, including inputs and preview. Protect that data and commit each save durably. Retry the same approval to reconcile a claimed write.
- MCP rate limiting now requires explicit configuration. Configure limits or enforce them upstream before upgrading. Python MCP accepts `consume_approval` for one-time host decisions. Auth principals support application-defined identity fields.
- Use `meta.actionStatus` for localized decision messages instead of parsing English text.
- Pass a server-side `session` to `agent.handle` in TypeScript or Python to remember one chat. The first reply uses JSON. A missing thread clears the stored ID without retrying the request.

- Python journals must persist the supplied cancellation state unchanged. A human refusal now records `declined` so a retry survives a failed thread save and the approval deadline. Existing `cancelled` records do not prove a human decision.

- Python now accepts a new message after an approval expires when the journal can cancel the matching pending request. A claimed write still requires reconciliation.

- Both SDKs infer reads and preview-backed actions when you omit `kind`. TypeScript also recognizes an explicit approval policy. Use `ToolKind` for drafts and to declare roles explicitly.

- **Breaking TypeScript provider changes.** Replace `openAICompatible()` with an [AI SDK provider](docs/typescript/providers/chat-completions.md). Replace the `jev` callback with `decide`. For AI SDK models, import `createAgent` and `AgentOptions` from `@agent-inside/core`. Replace `aiSdk(...)` with `createAgent({ model, decide, tools })`. Pass a model or a full tier map. Use `decisions(model)` from `@agent-inside/core/ai-sdk` in place of `aiSdkDecisions(model)` only when a callback is required. For custom transports, `defineProvider({ models, generate })` assumes tool support. Declare capabilities to support per-run output caps.
  - Replace `openRouter(key)` and `vercelGateway(key)` with application-selected AI SDK models. For dedicated decisions see [OpenRouter](docs/typescript/providers/openrouter.md) and [Vercel](docs/typescript/providers/vercel.md).
  - Pass `workersProvider(ai, gatewayId, { models })` a model ID or tier map. To preserve the old tiers use `{ routine: 'gpt-6-luna', reasoning: 'gpt-6.1-terra', advanced: 'gpt-6.3-astra' }`. Prefix each ID with `openai/` for OpenRouter or Vercel.

- **AI SDK 7.** Upgrade the optional AI SDK integration to `ai@^7.1.15` and matching model providers. With strict peer resolution, install `@ai-sdk/provider-utils@^5.0.96` alongside AI SDK. Direct connections remain SDK-free. Only provider-executed hosted tools are accepted. An image signature conflicting with the admitted attachment type is rejected before inference.

- **Breaking Python provider change.** Replace `openai_compatible(...)` and the `[chat]` extra with [`chat(client.chat.completions.create, model=...)`](docs/python/providers/chat-completions.md). Install the client separately. The application now owns credentials, endpoint, retries, redirects, timeouts and client lifetime. Keep `reviewer=` for a second model.

- **Breaking TypeScript type imports.** Six names have been removed. Runtime exports are unchanged by this cleanup.
  - Replace `PortableTools` with `Tools`. Use `const tools = { stock } satisfies Tools` to keep exact keys and per-tool service requirements. Use `Tools<Context>` to enforce a common context.
  - For AI SDK hosted tools and retention callbacks, replace `const tools: AgentTools = …` with `const tools = { … } satisfies NonNullable<AgentOptions['tools']>`. Import the SDK `AgentOptions` from `@agent-inside/core`. For a standalone callback, type its input explicitly, e.g. `retain(result: unknown)`.
  - Inline `ActionProjection` callbacks in `tool({ …, toModelOutput })` or annotate the callback's result parameter with the business result type.
  - Infer `ModelCapabilities` in `defineProvider` or use `NonNullable<ProviderOptions<Id>['capabilities']>[Id]`.
  - Replace `JevBinding` with `Parameters<typeof workersJev>[0]`. For `ResponsesBinding` alone, use the host's generation binding type. `workersProvider` requires a `WorkersProviderBinding` that supports both operations.

- **Custom TypeScript authentication.** Under strict function checking, a custom `ResourceAuth.authenticate()` result must accept any tool name in `consumeApproval` and any tool in `challenge`. Accept `name: string` and return `undefined` for unsupported names before checking the exact approval. No change is needed when using `createAuth()`.

- **Breaking TypeScript changes.** Remove `scope` from single-turn
  `agent.run` and `agent.runStreamed`. Keep it on stored threads and HTTP
  handlers. Remove static `approval: 'required'` and keep `preview` for
  actions that require confirmation. Dynamic approval results are unchanged.
  Rename `client.send`'s `context` option to `body`. The message wire format
  is unchanged. In custom endpoints, read `{ message, body }` from
  `readAgentRequest(request)`. Validate the extra fields in `body` and
  derive trusted `context` on the server.

- **Breaking Python history change.** In `agent.handle`, omitting `thread_id`
  or passing `None` starts a saved conversation. To keep a request stateless,
  change `thread_id=None` to `thread_id=False` on an unversioned agent.

- **HTTP approval permissions.** On an existing thread with versioned actions,
  `agent.handle` can now accept explicit approval and refusal. Apply approval
  checks to the chat route before upgrading. For separate permissions, keep
  chat message-only and call `thread.resume` on the approval route.
  See [TypeScript](docs/typescript/http.md#share-one-agent) and
  [Python](docs/python/http.md#confirm-a-change).

- **Legacy MCP clients.** For automatically paged reads with a published
  output schema, only a root `type: "object"` keeps full values and pages
  directly in `structuredContent`. For arrays, scalars and unions such as
  Python `TypedDict | None`, read both forms from `structuredContent.result`.
  Both SDKs advertise both shapes when representable and limit input
  cursors to 96 Unicode code points.

- **Breaking TypeScript change.** `bindTools()` returns a named map. Replace
  array destructuring with `const tools = bindTools({ stock })` and call
  `tools.stock(input)` or `tools.stock(input, { context })` when services are required.
  Bound tools no longer expose `.execute()`. Keep the handler in `tool({ execute })`.
  Direct calls reject invalid arguments and return projected action fields under
  `output`. Enable [preview matching](docs/typescript/direct-tools.md#preview-a-direct-action)
  with `{ preview: true }` for direct writes.

- **Breaking TypeScript changes.** Remove `readOnly` from MCP access and
  omit `consumeApproval` on read-only requests. Use `enabled` with the current
  context for per-tool access. Move any `execution.reviewPreview` checks to
  the app before accepting a decision. Recheck business limits at commit.
  Both removed options are rejected.

- **Breaking changes.** Declare `enabled` on every MCP tool in both SDKs.
  For writes, supply a preview and a host approval path even if the app
  can execute immediately. Registered tools reflect current access on
  every list and call. Unsupported tool cursors return `-32602`.
- Call `bindTools(tools)` without `authenticated`. A missing availability
  rule leaves the binding's `enabled` undefined. MCP enforces explicit access.
- **Breaking changes.** Move `limitTokens` and `limit_tokens` into the run limits
  shown below. Replace Workers `deadlineMs` with `limits.timeoutMs` on each run.
  The per-generation timeout must be at least 1000 ms. Model-specific settings
  respect an explicit shared output cap. The adapter
  no longer fetches gateway logs for missing charges.

- **Breaking changes.** Both SDKs route by capability and report actual
  charges only. Remove model rates and OpenRouter pricing options. A missing
  charge leaves the total unknown. Connect your own
  [OpenRouter clients](docs/typescript/providers/openrouter.md) with the AI SDK entry point.
  Read usage on the turn. The AI SDK usage adapter is internal.
- MCP page size applies to tools alone. Host resource and prompt cursors
  pass through unchanged. Connect a [host approval callback](sdk/typescript/mcp/README.md#host-approval)
  to expose TypeScript actions.
- PAT issuance requires `canIssueTokens: true` from the host. Retire the
  delegation endpoint and [reissue delegated tokens](sdk/typescript/auth/README.md#moving-an-existing-deployment).
  Auth checks scopes internally. Remove imports of `scopeGrant` and `tokenIssueScope`.

- **Breaking change.** Pass the remaining tokens for one run as `limits.tokenBudget`
  in TypeScript or `limits["token_budget"]` in Python. This replaces `limits.maxTokens`,
  `max_tokens`, `limits["max_tokens"]` and the SDK budget APIs. Applications own balances, reservations,
  periods and model statistics. Record actual usage after each run. Finish
  pending operations with the original runtime before upgrading.
  HTTP responses keep `meta.usage.totalTokens` and omit `meta.budget`.
  [Account for usage across requests](docs/architecture.md#account-for-usage-across-requests).
- Use `createAgentClient` for content negotiation. The standalone `agentAccept`,
  `isEventStream` and `summarizeRun` exports and the `/structured` subpath are removed.
  See the [server report example](examples/typescript/usage.mjs).
- `@agent-inside/core/tools` and MCP no longer require a Zod peer. Replace the
  `pageCursor` export with [automatic paging](docs/typescript/tools.md) or
  declare the cursor in your own input schema.
- Preserve explicit JSON nulls in modern Python MCP tool results.
- Provide tool attributes when starting OpenTelemetry spans so samplers can use them.

- Define selection and history reads with `tool` and screen proposals with
  your own schema. Built-in terminal names are internal. Validate client
  dialogue at the application boundary and keep checkpoints on the server.
- **Breaking change.** Replace `/context`, `/context/schema` and browser
  `history.prepare` with [threads or app-owned dialogue](docs/typescript/context.md).
  Use the app's reader or `pageToolResult` for long documents. Import types
  from Core instead of `/portable`. The [store tests](test/thread-store.ts) replace `/testing`.
  Move issuer and account management out of Auth. Replace the former
  `/cloudflare` helpers with [`cloudflare()`](sdk/typescript/auth/README.md#cloudflare-workers)
  for a private authorization Service Binding. Replace `/client` and `/mysql`
  with app-owned UI and storage. [Drain pending approvals and reconcile
  uncertain writes](sdk/typescript/auth/README.md#moving-an-existing-deployment).
- **Breaking TypeScript changes.** Import `ToolKind` from the Core root.
  Replace `approvedAction` with [preview and confirmation](docs/typescript/confirmation.md).
  Direct callers consume approvals through `bindTools`. Replace `messageHistory`
  with [prior dialogue or durable threads](docs/typescript/context.md#application-owned-history).
  HTTP clients no longer expose `meta.checkpoint`.
- OAuth distinguishes missing and invalid credentials and challenges for
  missing scopes only when a new grant can satisfy them.
- A changed execution contract returns `thread_conflict` on approval,
  including TypeScript threads without checkpoints.
- Update dashboards to read `gen_ai.invoke_agent.duration` and
  `gen_ai.execute_tool.duration` in seconds. Read stage timing and token counts from spans. The custom
  `agent.duration` histogram and `agent.tokens` counter are removed.

- **Breaking change.** A standalone SDK run keeps no conversation history.
  Use `agent.thread()` in both SDKs for follow-ups. Reopen by ID with a trusted
  scope. [Compare the conversation APIs](docs/sdk-differences.md#shared-conversation-contract).
- When access is revoked before a read or initial action preview, check `errorCode` in TypeScript
  or `error_code` in Python for `forbidden`. Python callers previously caught
  `PermissionError` for this SDK check. Exceptions raised by the application
  still follow the application error path.

- **Breaking changes for MCP adapters.** Key TypeScript `toolMetadata` by
  tool object in a `Map` and Python `tool_metadata` by function.
  In Python, pass the same tool list to chat and MCP instead of passing
  an Agent to MCP. Use `version`, `operation` and `journal.approve` for writes.
  Set Python tool titles on `@tool`. Drafts return `proposed` over MCP.
  An action with `to_model_output` also shares its projected receipt over MCP.
  Move TypeScript `annotations` hints into those entries and set titles on tools.
  For manual HTTP access, omit `consumeApproval` instead of passing `null`
  and move the third `handle` argument into `access.challenge`. Forward
  `register` when wrapping a manual server for Workers. The `authorization`
  tag is gone. See the [TypeScript](sdk/typescript/mcp/README.md) and
  [Python](docs/python/mcp.md) examples.

- **Breaking change for TypeScript Auth.** Pass `createAuth()` directly to
  `createMcpServer({ auth, ... })`. Replace `forCredential` with a membership
  `context(grant)` factory and replace restrictions with selected `resourceIds`.
  Before switching traffic, revoke old grants and personal tokens, expire
  pending approvals, rotate the membership credential version and require
  fresh consent. See the [Auth guide](sdk/typescript/auth/README.md).

- TypeScript and Python chat can quote a change and request approval from
  a single action with `preview`. MCP registration stays explicit.
- **Breaking change.** Chat previews inherit the action's access check.
  Review display fields before exposing them to chat. Register independent
  estimates as reads, including any estimates offered over MCP.

## 0.3.0

### One agent for chat, screens and MCP tools

- [Try TypeScript or Python in the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/).
  Inspect the model request, review and MCP tool definitions without an API key.
- **Breaking TypeScript change.** Register only `createAgent({ model, tools })`.
  Supply trusted context, scope and per-user allowances from your app. Use `createAuth` for MCP.
  Attach durable conversations with `agent.threads`. Pass instructions,
  limits, observers and budgets per invocation.
  Pass a plain tool map to chat and MCP.
  Resolve effective OAuth grants into the caller's context before MCP dispatch.
  Replace handwritten `ReadTool` objects with `tool()` for direct models.
  Use `reservedTokens` from `@agent-inside/core` for both fixed and estimated
  reservations. It replaces `reservedResponseTokens` from `/structured`.
  Choose one of `maxTurnTokens` and `maxOutputTokens` for a reservation.
  Monthly budgets use a fixed hold. Set generation limits on the run.
  Use `satisfies Tools` for the shared tool map.
  Agent delegation and parent/root run IDs have been removed. Resolve pending
  delegated actions before upgrading. Snapshots containing delegated commands are rejected.
  Workspace `stepUp` receives the registered tool object. Compare it by identity.
  Old catalog configurations and unprocessed scope arrays are rejected.
  [Earlier migration notes](https://github.com/rdlabo-dev/agent-inside/blob/19663cba0e6653232641a74d145c642ae698baa5/docs/typescript/tool-migration.md)
- **Breaking Python change.** Register every function in `tools`. Published previews now use the preview function name. A public preview must pass both read and preview access checks and cannot use automatic pagination. Mark writes
  with `@tool(kind=ToolKind.ACTION)` and drafts with `@tool(kind=ToolKind.PROPOSAL)` before moving them out of
  `actions` and `proposals`. Undecorated functions are reads.
  Implement `review` and optional `classify(question)` on the model provider.
  The Python agent no longer accepts `reviewer` or a per-run `routing` argument.
- Python can resume conversations by ID using `agent.threads(store)`, return
  typed answers through `result.output` and draft edits as proposals.
  Use `run_streamed` to follow progress. Use `thread.resume` for decisions
  and `thread.recover` for recovery. Standalone cancellations belong to the host.
- Both SDKs use the Rust runtime to page large tool results.

### Serve the same agent over JSON and SSE

- **Breaking HTTP change.** Remove `handleAgent`. Return
  `(await agent.run(request, options)).toResponse()` for JSON or
  `agent.runStreamed(request, options).toResponse()` for SSE. Keep authorization
  and session updates in your route. [HTTP migration](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/typescript/http.md)
- Test custom thread and budget stores with `@agent-inside/core/testing`.
  The examples cover approval and storage, with smoke checks for Bun and Deno.

- **Breaking tool access change.** Replace permission lists and visibility
  callbacks with `enabled` on each tool. For shared chat, include the current
  membership revision in the conversation scope.
  Pass trusted context to chat and MCP. Set `enabled` explicitly on every MCP
  tool. Move screen availability checks to the tool. OAuth scopes still
  restrict delegated access. In Python use `@tool`
  with `enabled` instead of filtering by name on the agent.
  Settle pending writes before upgrading. Start new conversations after the
  storage key and snapshot changes.

### Tool inputs and runtime fixes

- Closed model inputs reject undeclared fields before parsing, including
  nested objects and array elements. An action or proposal rejected for extra
  fields needs new user input before another attempt. Explicitly open schemas
  still accept extra fields.
- Cancelling a queued HTTP request returns 499 even while an earlier request
  is still uploading. Later requests keep their place in the thread.
- Python tools accept nullable annotations such as `str | None` on CPython 3.12 and 3.13.
- The shared Rust runtime now handles billing, budget checks, provider failures
  and evidence rules. Python and Workers replay report complete usage summaries.

### Upgrade from 0.2.0

- **Breaking Python registration changes.** Replace bare `-> dict` return
  annotations with a `TypedDict` or project the result to a supported type.
  Keyword-only `context` is supplied by the host. Rename any model input
  that used this parameter. [Python tools](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/tools.md)

- **Breaking TypeScript registration changes.** Import `createAgent` from
  `@agent-inside/core`. For AI SDK models, pass `model: aiSdk(languageModel)`
  using `aiSdk` from `@agent-inside/core`. Use `agent.handle` for HTTP
  and `agent.run(message, { output })` for structured results. Use `ToolKind.Read`,
  `ToolKind.Action` or `ToolKind.Proposal` in typed definitions.

- Auth and MCP can load without the Agent runtime. The Auth client also avoids loading WebAssembly. Existing `@agent-inside/core/access` imports still work.

- **Breaking TypeScript imports.** Import shared tools, HTTP helpers, errors
  and `Usage` from `@agent-inside/core`. Structured calls also report
  incomplete token totals as `null`. The experimental entry points and
  `/presentation` are removed. See the [import guide](https://github.com/rdlabo-dev/agent-inside/blob/19663cba0e6653232641a74d145c642ae698baa5/docs/typescript/tool-migration.md#core-imports).

- **Breaking change for NestJS apps.** Remove `@agent-inside/nestjs` when
  upgrading Core. Register your existing agent and MCP server with NestJS
  providers. See the [NestJS migration guide](https://github.com/rdlabo-dev/agent-inside/blob/19663cba0e6653232641a74d145c642ae698baa5/docs/typescript/tool-migration.md#nestjs).

- Python can now serve typed reads over MCP Streamable HTTP with the optional
  `mcp` extra. Select the tools for each request and share them with chat.
  For writes, expose [versioned actions](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/mcp.md#offer-a-change)
  with a host-issued operation ID and journal. Keep approval in the app.

- All four npm packages require Node.js 22.0.0 or later and target ES2024.
- Python requires standard CPython 3.12+. Stable ABI wheels target Linux
  x86_64 and arm64, macOS arm64, and Windows x86_64.
- Read Python token counts and cost from `result.usage`. For example, replace
  `result.total_tokens` with `result.usage.total_tokens` and `result.cost` with
  `result.usage.cost`. When constructing a `Result`, pass one `Usage` object.
- Building the shared Rust runtime from source now requires Edition 2024.
  The packaged SDKs include the runtime.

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
