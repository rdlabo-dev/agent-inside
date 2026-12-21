# SDK differences

Use the [developer guide](README.md) to find a task. The examples below translate
calls between the two SDKs. Keep each conversation in the SDK that created it.

For a direct lookup, call `await tools.tables({ guests: 4 })` in TypeScript or `tables(4)` in Python.
TypeScript [direct bindings](typescript/direct-tools.md#preview-a-direct-action)
support opt-in preview matching across app requests. Python decorators retain
ordinary function calls. Calling the Python function directly leaves validation,
access and preview matching to the application.

## Choose a reviewer

Use `createAgent({ model, tools, decide })` or `Agent(model, tools=tools, reviewer=reviewer)`.
TypeScript uses the override for routing and review. Python keeps classification
with the generation provider and calls the second provider's `review` method.
Omit the override to keep the connection's defaults.

## Choose how to run

| Goal | TypeScript | Python |
| --- | --- | --- |
| Ask once on an unversioned agent | `agent.run(message)` | `agent.run(message)` |
| Start a conversation | `agent.thread()` | `agent.thread()` |
| Reopen a conversation handle | `agent.thread({ id })` | `agent.thread(id=key)` |
| Ask a follow-up | `thread.run(message)` | `thread.run(message)` |
| Pass the remaining tokens for one run | `{ limits: { tokenBudget: remaining } }` | `limits={"token_budget": remaining}` |
| Limit attempts | `{ limits: { maxSteps: 3 } }` | `limits={"max_steps": 3}` |
| Ask once over HTTP (unversioned) | `agent.handle(request)` | `agent.handle(request)` |
| Start or continue a chat on the server | `agent.handle(request, { session })` | `agent.handle(request, session=session)` |
| Continue over HTTP | `agent.handle(request, { threadId: id })` | `agent.handle(request, thread_id=key)` |

Await the run and HTTP calls. With a versioned agent, omitting the ID starts a new thread for approval and recovery. Pass a session to keep the ID on the server. Both SDKs retain up to 100 local conversations per agent. On a server, bind
the authenticated owner when starting and resuming a thread. Each SDK
uses its own storage format. Keep outstanding operations with their
original binding and store.

Keep thread IDs in server-side sessions. Authorize the current user to
read the whole saved conversation before reopening it. A user who can
still read both venues may keep the conversation when switching venues.
Refresh tool context for the current venue. History is not live inventory.
Resume a pending operation only against its original
authorized target. Bind the preview revision to the venue, record and
terms, even when two records have the same local version number.
On ordinary agents, omitting the ID skips storage. Use `agent.thread()` to start a conversation.
Keep the [user’s balance](architecture.md#account-for-usage-across-requests)
in the application, independently of conversation IDs.

TypeScript returns a stream with events and a result promise. Python yields
the final result in the last event of an async iterator. TypeScript attaches
a store with `load`, `save` and optional locking. Python opens a locked row
with an async context manager. Python stores approval records in the locked row by default. A host can also supply its own journal. Both services must verify a write
against the approved revision and handle duplicate delivery.

## Publish actions over MCP

Both servers limit visible calls to 100 per rolling second per instance by default.
Configure `maxCallsPerSecond` or `max_calls_per_second` with a positive integer.
Keep the instance alive between requests. Apply cross-instance quotas at the gateway.

Both SDKs require explicit `enabled` on MCP tools and hide writes without a
host approval path. TypeScript requires a preview and `consumeApproval`,
even for actions that run immediately in chat. Python accepts `consume_approval` with `version` for one-time decisions, or `operation`
and `version` to bind a journal that can supply the preview and claim approval.
Check `structuredContent.status` even on an MCP tool error. After a lost
reply, `not_executed` confirms no change. A new request can proceed.
For `outcome_unknown`, verify the receipt first. Never replay either write automatically.
Both SDKs leave resource and prompt pagination to the host.

## Interpret a run

Use `result.finishReason` in TypeScript and `result.finish_reason` in Python.
Both report `interrupted` for a pending decision. Inspect `interrupt` to show the approval.
Python also exposes a draft `proposal` and provider retry delay. TypeScript can turn a result into a
Fetch response with `toResponse()`. Python hosts use the Starlette handler.

Both report token totals, cost and calls. Unknown counts are `null` in
TypeScript and `None` in Python. A run can stop with `budget_exceeded`.
TypeScript also includes individual model and tool dispatch entries in
`usage.entries`. Python uses a locked row or a separate journal with `run_id` for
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
| Store completed text or typed answers | `createAgent({ model, tools, storage: conversations })` | `Agent(model, tools=tools, storage=store)` |
| Enable action approvals | `storage: conversations, version` | `storage=store, version=version` |
| Restore a preview | `thread.pending({ context })` | `thread.pending(context=shop)` |
| Answer a preview | `thread.resume({ interruptId, approved }, { context })` | `thread.resume(interrupt_id=key, approved=approved, context=shop)` |

Resubmit interrupted reads with the current allowance. Neither SDK saves
partial results. A new attempt can observe updated availability or prices.
Treat the store as private application data. Change the version for incompatible
tools and start a new thread when access changes.

`pending` returns the saved pending preview without running the preview function
again. Approval checks the current preview before a write. Repeating a completed
decision acknowledges it without another write.
Always display the returned preview and submit its current ID. Decline a
specific preview with `approved=false`. If the available tools change, approval,
refusal and repeated decisions return `thread_not_found`. A pending decision
stays open for the original authorized conversation until it expires.
A new message can replace an expired offer only after the store retires that exact pending request.
Expiry records no user decision. Once a write is claimed, reconcile its outcome with the business service.

Both SDKs return an error result for these conversation outcomes. Check
`errorCode` in TypeScript or `error_code` in Python.

| Outcome | Code |
| --- | --- |
| Missing conversation or changed tool set | `thread_not_found` |
| Expired approval or unresolved write | `thread_conflict` |
| Decision for a different preview | `invalid_request` |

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

- Read `meta.threadId` from the JSON response or final SSE `reply`. A standalone turn has a null ID. Unknown token usage is `null`.
- Structured data goes in `data`. Use the public schema of the serialized value on the client.
- For approval, display `meta.interrupt.summary`, changes and warnings. On the same authenticated endpoint, send exactly `{ interruptId, approved }` with the displayed ID and a boolean before `expiresAt` (Unix milliseconds). The server supplies the existing thread ID after checking access. Use `meta.actionStatus` for localized decision results (`completed`, `declined` or `not_executed`). Never submit approvals as model input.
- With a server-side `session`, the first reply uses JSON to save the new ID before streaming later turns. A 404 clears the ID without resending the message.
- For messages, both adapters default to JSON. Request `text/event-stream` explicitly with a positive quality. Higher quality wins, then header order. A wildcard alone keeps JSON.
- With SSE, consume `progress` events with a string `stage`, then one `reply` carrying the same envelope or an `error` with `status`, `code` and `message`. Check for a JSON response before decoding a stream.

## Platform-specific guides

The TypeScript SDK also covers [AI SDK history and retries](typescript/history-internals.md), [PostgreSQL, D1 and Redis adapters](typescript/storage-backends.md), [browser media](typescript/client-input.md),
[a headless UI](typescript/headless-ui.md), [Workers bindings](typescript/providers/cloudflare.md),
[Vercel AI Gateway](typescript/providers/vercel.md) and [direct tool calls](typescript/direct-tools.md).
