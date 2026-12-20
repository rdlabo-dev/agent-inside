# SDK differences

Choose the language of your app. The examples follow the same guest from
a table lookup to a confirmed booking change. Use the
[TypeScript API](typescript/api.md) or [Python API](python/api.md) for call signatures.

| Task | TypeScript | Python |
| --- | --- | --- |
| Register a tool | [Standard Schema](typescript/tools.md) | [Function annotations](python/tools.md) |
| Choose a provider | [Connections](typescript/providers/README.md) | [Connections](python/providers/README.md) |
| Use OpenRouter | [Direct or AI SDK](typescript/providers/openrouter.md) | [Direct](python/providers/openrouter.md) |
| Configure a turn | [Run options](typescript/invocation.md) | [Run options](python/invocation.md) |
| Set an allowance | [Usage and cost](typescript/usage.md) | [Usage and cost](python/usage.md) |
| Continue by ID | [Conversations](typescript/conversations.md) | [Conversations](python/conversations.md) |
| Supply history | [Context](typescript/context.md) | [Context](python/context.md) |
| Persist conversations | [Store recipes](typescript/store-recipes.md) | [Store recipes](python/store-recipes.md) |
| Review a change | [Approval](typescript/confirmation.md) | [Approval](python/confirmation.md) |
| Recover after a disconnect | [Checkpoints](typescript/execution.md) | [Checkpoints](python/execution.md) |
| Request a typed answer | [Output schema](typescript/structured.md) | [Return type](python/structured.md) |
| Serve JSON or SSE | [Fetch](typescript/http.md) | [Starlette](python/http.md) |
| Populate a form | [Screen](typescript/screen.md) | [Screen](python/screen.md) |
| Share tools | [MCP](typescript/mcp.md) | [MCP](python/mcp.md) |
| Connect an application | [Restaurant](typescript/restaurant.md) | [Restaurant](python/restaurant.md) |

TypeScript [direct bindings](typescript/tools.md#preview-a-direct-action)
support opt-in preview matching across app requests. Python decorators retain
ordinary function calls. Calling the Python function directly leaves validation,
access and preview matching to the application.

## Choose how to run

| Goal | TypeScript | Python |
| --- | --- | --- |
| Ask once without saving history | `agent.run(message)` | `agent.run(message)` |
| Start a conversation | `agent.thread()` | `agent.thread()` |
| Reopen a conversation | `agent.thread({ id, scope })` | `agent.thread(id=key, scope=scope)` |
| Ask a follow-up | `thread.run(message)` | `thread.run(message)` |
| Pass the remaining tokens for one run | `{ limits: { tokenBudget: remaining } }` | `limits={"token_budget": remaining}` |
| Limit attempts | `{ limits: { maxSteps: 3 } }` | `limits={"max_steps": 3}` |
| Start a chat over HTTP | `agent.handle(request)` | `agent.handle(request)` |
| Continue over HTTP | `agent.handle(request, { threadId: id })` | `agent.handle(request, thread_id=key)` |
| Skip HTTP history | `agent.handle(request, { threadId: null })` | `agent.handle(request, thread_id=False)` |

Await the run and HTTP calls. With a versioned store, use a thread for
every turn. Both SDKs retain up to 100 local conversations per agent. On a server, bind
the authenticated owner when starting and resuming a thread. Each SDK
uses its own storage format. Keep outstanding operations with their
original binding and store.

Both SDKs require a trusted owner scope for stored threads. Direct runs
in either SDK omit the scope and never read or save thread history.
TypeScript also requires a scope on `handle` when storage is attached.
Keep the [user’s balance](architecture.md#account-for-usage-across-requests)
in the application, independently of conversation IDs.

TypeScript returns a stream with events and a result promise. Python yields
the final result in the last event of an async iterator. TypeScript attaches
a store with `load`, `save` and optional locking. Python opens a locked row
with an async context manager. For actions, the Python host provides a journal
and checks authorization at claim time. Both services must verify a write
against the approved revision and handle duplicate delivery.

## Publish actions over MCP

Both SDKs require explicit `enabled` on MCP tools and hide writes without a
host approval path. TypeScript requires a preview and `consumeApproval`,
even for actions that run immediately in chat. Python uses `operation`
and `version` to bind a journal that can supply the preview and claim approval.
Check `structuredContent.status` even on an MCP tool error. After a lost
reply, `not_executed` confirms no change. A new request can proceed.
For `outcome_unknown`, verify the receipt first. Never replay either write automatically.
Both SDKs leave resource and prompt pagination to the host.

## Interpret a run

Use TypeScript `finishReason` or Python `status` to branch on the outcome.
Python also exposes the runtime's detailed `finish_reason`, a draft
`proposal` and provider retry delay. TypeScript can turn a result into a
Fetch response with `toResponse()`. Python hosts use the Starlette handler.

Both report token totals, cost and calls. Unknown counts are `null` in
TypeScript and `None` in Python. A run can stop with `budget_exceeded`.
TypeScript also includes individual model and tool dispatch entries in
`usage.entries`. Python uses a host-owned journal with `run_id` for
correlation. A changed journal revision can produce `version_conflict`.

If access is revoked during review, before a read or the initial action
preview, both SDKs return status `error` and code `forbidden`. Neither
the read nor the preview runs. Usage
includes model calls already made. Check `result.errorCode` in TypeScript or
`result.error_code` in Python. A JSON response carries HTTP 403. An SSE
stream already in progress delivers the same status in its error event.

Pass an AbortSignal or use the stream controls in TypeScript. In Python,
cancel the asyncio task and supply corrections through `steering`.
These controls are specific to the execution environment.

## Shared conversation contract

| Goal | TypeScript | Python |
| --- | --- | --- |
| Store completed text or typed answers | `agent.threads({ conversations })` | `agent.threads(store)` |
| Save intermediate reads for recovery | `agent.threads({ conversations }, { version, checkpoints: true })` | `agent.threads(store, version=version)` |
| Restore a saved turn | `thread.recover(runId, { context })` | `thread.recover(run_id, context=shop)` |
| Answer a preview | `thread.resume({ interruptId, approved }, { context })` | `thread.resume(interrupt_id=key, approved=approved, context=shop)` |
| Abandon an unfinished checkpoint | `thread.discard(runId, { context })` | `thread.discard(run_id)` |

Supply the current token allowance when recovering reads. Use ordinary history
for typed output. Checkpointed turns accept text. Recovery can call the model
again and reuse an identical saved read. A correction invalidates those reads.
Treat the store as private application data. Change the version for incompatible
tools and rotate the owner scope when access changes.

Recovery returns the saved pending preview without running the preview function
again. Approval checks the current preview before a write. Repeating a completed
decision acknowledges it without another write.
Always display the returned preview and submit its current ID. Decline a
specific preview with `approved=false`. Use `discard` with the run ID to
abandon the entire unfinished request, including a pending approval.
Once a write is claimed, reconcile its outcome with the business service.

Both SDKs return an error result for these conversation outcomes. Check
`errorCode` in TypeScript or `error_code` in Python.

| Outcome | Code |
| --- | --- |
| Missing conversation or different owner | `thread_not_found` |
| Expired approval or conflicting checkpoint | `thread_conflict` |
| Decision for a discarded or different preview | `invalid_request` |

TypeScript also supports approvals without saving intermediate reads. Python
binds checkpoints and action journaling together when given a version.
Storage implementations and serialized snapshots are specific to each SDK.

A contract version identifies the handler and schema. A preview revision
identifies the business data. Both SDKs [reject prior consent](../test/fixtures/tool-contract/approval.v1.json)
with `thread_conflict` and perform no writes when the contract changes,
even if the preview looks identical. Decline the old interrupt with
`thread.resume({ interruptId, approved: false })` or
`thread.resume(interrupt_id=key, approved=False)` before starting a new turn.
A changed business revision requires a new preview and decision.

## Shared HTTP contract

Send `{"message":"A table for four?"}` to the authenticated route.
The host chooses the owner and conversation. The
[TypeScript client](typescript/http.md) accepts both Fetch and Starlette responses.

```json
{"data":{"text":"7 pm or 8 pm","finishReason":"completed"},"meta":{"threadId":"chat-1","usage":{"totalTokens":42}}}
```

- A standalone turn has `meta.threadId` set to `null`. Unknown token usage is `null`.
- Structured data goes in `data`. Use the public schema of the serialized value on the client.
- For approval, display `meta.interrupt.summary`, changes and warnings. On the same authenticated endpoint, send exactly `{ interruptId, approved }` with the displayed ID and a boolean before `expiresAt` (Unix milliseconds). The server supplies the existing thread ID and scope. Never submit approvals as model input.
- For messages, both adapters default to JSON. Request `text/event-stream` explicitly with a positive quality. Higher quality wins, then header order. A wildcard alone keeps JSON.
- With SSE, consume `progress` events with a string `stage`, then one `reply` carrying the same envelope or an `error` with `status`, `code` and `message`. Check for a JSON response before decoding a stream.

## Platform-specific guides

The TypeScript SDK also covers [browser media](typescript/client-input.md),
[a headless UI](typescript/headless-ui.md), [Workers bindings](typescript/providers/cloudflare.md),
[Vercel AI Gateway](typescript/providers/vercel.md) and [npm migration](typescript/tool-migration.md).
