# Agent API

For a working example, start with the [table lookup](README.md#ask-about-a-table).
For exact types, use the [API index](reference.md).

## Create an agent

Call `createAgent({ model, tools })` once. Import `createAgent` and `AgentOptions`
from `@agent-inside/core` for [all providers](providers/README.md).

Core reviews proposed operations and conversation summaries. Ordinary text
replies skip review. Confirm writes against business receipts.

For [persistent conversations](conversations.md#persist-a-conversation), pass
`storage: { conversations }`. For [approvals](confirmation.md), use a locking
store and `storage: { conversations, version: 'booking-v1' }`. Reuse one agent
per store. Each construction initializes the model adapter and tools.
Use `satisfies AgentOptions` to preserve the storage mode. A wrapper that
accepts either mode can use `agent.thread().run(...)` for both.

The tool map determines which services each run requires. Declare them on the
handler with `ToolContext<Services>` and supply them as `context` on each run.
Use `satisfies` to preserve tool names and `AgentOf<typeof options>` for injection.

`AgentInput` accepts text or [ordered content parts](client-input.md). Both
`run` and `runStreamed` also accept a [Fetch request](http.md). A thread
groups turns for one owner and conversation.

## Methods

| Method                                  | Returns         | When to use it                                      |
| --------------------------------------- | --------------- | --------------------------------------------------- |
| `agent.run(message, options?)`          | `Promise<RunResult>` | Run a turn or continue by ID                   |
| `agent.runStreamed(message, options?)`  | `StreamedRun`  | Observe live progress and await the final result    |
| `agent.handle(request, options?)` | `Promise<Response>` | Serve [JSON or progress events](http.md) |
| `agent.thread({ id }?)` | `Thread` | Start a [conversation](conversations.md) or reopen one by ID after checking access |
| `thread.run(message, options?)`         | `Promise<RunResult>` | Continue with the handle’s ID             |
| `thread.runStreamed(message, options?)` | `StreamedRun`  | Continue with progress events                       |
| `agent.pending({ threadId, context })` | Promise of an interrupt, unresolved marker or `undefined` | Inspect a saved approval on a versioned agent |
| `agent.resume(decision, { threadId, context })` | `Promise<RunResult>` | Apply an explicit decision on a versioned agent |
| `thread.pending(options?)` | Promise of an interrupt, unresolved marker or `undefined` | [Restore the approval screen](confirmation.md#restore-the-approval-screen) without running a turn. |
| `thread.resume(decision, options?)` | `Promise<RunResult>` | With a versioned portable action. [Approve or decline a stored action](confirmation.md) |

Use a server-authorized thread ID to continue a conversation. Without an ID,
a versioned agent starts a new thread. An unversioned agent skips storage
and returns `threadId: null`.
For [HTTP](http.md), omit `threadId` for a new chat, supply an ID to continue,
or pass `null` for one request on an unversioned agent.

### Authenticated agents

Derive [access and context](http.md#per-user-tool-permissions) on the server.
Check `enabled` per tool and enforce ownership in the service.
For [MCP](mcp.md#share-a-permission-rule), verify bearer credentials
or pass authorized services from your middleware.

## Run options

Supply fresh context, cancellation and limits for each invocation, including
approval. Never spread user JSON into these options.

| Option         | Default                                    | Meaning                                                                                                          |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `threadId` | Omitted | Continue an authorized conversation by ID, including streamed runs. Omit for a single unsaved turn on ordinary agents or a new thread on versioned agents. Cannot be combined with `prior`. |
| `prior` | None | On an unversioned run without an ID, pass authorized [question and answer pairs](context.md) in chronological order. |
| `ephemeral` | None | [Model-visible screen data](invocation.md#supply-temporary-screen-data) for this turn. |
| `context`      | No services                                | Private object or function returning the current context or null. Required for tools typed with a required context.                        |
| `limits` | Runtime defaults | [Narrow steps, retries, output or timeout](invocation.md) for this call. |
| `output` | Text | Supply a Standard Schema with a JSON Schema input converter for a [typed result](invocation.md#get-a-typed-result). |
| `instructions` | None | Trusted guidance for this invocation. |
| `onEvent` | None | Observe events for this invocation. |
| `signal`       | No cancellation                            | Pass an `AbortSignal` from the request or an abort controller.                                                   |

## Result

Use `turn.finishReason` to narrow `RunResult`.
On success, read the answer from `turn.text`. For application-specific terminal
objects see [structured replies](structured.md).

| Field          | Contract                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `text`         | Accepted answer or English failure message                                                              |
| `runId`        | Server-side execution ID. |
| `output`       | Validated result on a completed [typed run](invocation.md#get-a-typed-result) only |
| `threadId`     | ID attempted by this run. A failed first turn creates no saved conversation.                            |
| `usage`        | This run's `totalTokens` and USD `cost` (each nullable independently), plus per-inference `calls`                   |
| `trace`        | Server-side routing decisions, calls, reviews and tool activity                                         |
| `errorCode`    | Machine-readable code on a failed turn. [Translate it in your app](http.md#translate-assistant-errors). |
| `toResponse()` | Fetch Response with the [client fields](http.md#share-one-agent) or an HTTP error                       |

Read `turn.usage.inputTokens` and `turn.usage.outputTokens` independently.
A missing count on any call makes that side of the total `null`.
Check each call's `usageStatus` before treating reported totals as a complete bill.

## Completion and recovery

| FinishReason   | Value             | What to do                                                                    |
| -------------- | ----------------- | ----------------------------------------------------------------------------- |
| Completed      | `completed`       | Display the answer and retain the ID                                          |
| Interrupted    | `interrupted` | Show `turn.interrupt.summary`, retain the thread ID and collect an explicit decision. |
| MaxSteps       | `max_steps`       | Ask for clarification or review the step limit                                |
| BudgetExceeded | `budget_exceeded` | Check remaining tokens before another attempt                                  |
| Cancelled      | `cancelled`       | Stop displaying progress and account for work already done                    |
| Error          | `error`           | Check `errorCode`, e.g. `thread_not_found`, `unavailable` or `internal_error` |

Completed and interrupted runs persist their state. Use idempotency keys
for writes and [reconcile uncertain outcomes](confirmation.md#reconcile-an-uncertain-write).

Invalid configuration, malformed IDs and unknown tool names can throw. Handle these integration errors separately
from a failed RunResult. An unknown thread ID returns
`thread_not_found`. Never retry that request as a new turn.

## Streaming

Use `agent.handle` for [HTTP content negotiation](http.md#share-one-agent).
For custom delivery, use `agent.runStreamed` or `thread.runStreamed`.
The client receives progress and a final reply. For typed output,
[select public fields](invocation.md#get-a-typed-result) before returning them.

### Observe events on the server

Use `events` for custom delivery or [steer and cancel](invocation.md#correct-a-running-task).
Choose one consumer per run, either `events` or `toResponse()`. Both
leave `result` available without starting a second execution.

```js
const { events, result } = agent.runStreamed('A table for four tonight?');
for await (const event of events) {
  if (event.type === 'stage.started') console.log(event.stage);
}
const turn = await result;
```

Execution starts immediately. A valid run emits `run.started`, progress
and `run.completed` with the same result as `result`. Malformed input can
yield only `run.completed`. Execution errors reject both the iterator and
the result. Pass a signal to cancel. Keep the final event on the server.

Order events by `sequence` within each `runId`. Gaps can indicate private
events. Each resume has its own run ID. Group [charges](usage.md#per-attempt-usage-records)
by `usage.recorded.entry.runId` and deduplicate by `entry.id`.

## Observing a run

Pass `onEvent(event)` to `run`, `runStreamed` or `handle`. Import the readonly discriminated union `AgentEvent`
from `@agent-inside/core`. Each accepted run has a random `runId`. Concurrent
runs on a shared agent can interleave. Use the pair `(runId, stepId)` to
correlate progress with `turn.trace`. IDs are diagnostic, never credentials.

| Event | Meaning |
| --- | --- |
| `run.started` | The run entered execution. HTTP parsing and configuration checks are outside the run. |
| `route.selected` | Minimum difficulty and selected model tier. |
| `stage.started` / `stage.completed` | One classification, generation, review or compaction attempt. Completion includes status, reported tokens and the model when known. |
| `review.completed` | The review step links its verdict to a generation or summary via `targetStepId`. A rejected generation still costs tokens. |
| `tool.started` / `tool.completed` | Local dispatch after validation and review. Includes built-in reply tools. Completion distinguishes completed, proposed, confirmation_required, rejected, failed and cancelled. |
| `usage.recorded` | Server only. One immutable usage entry per attempted model call or tool dispatch. |
| `run.completed` | One final status after metering and any history write, including failures and cancellation. Includes totalTokens and a stable errorCode when available. |

Observer callbacks run synchronously in event order. Returned promises
are ignored and observer failures are isolated. Use `parentStepId` for
nested calls and `durationMs` for elapsed time. Observers see metadata
only. Keep sensitive data out of tool and model names. Record durable
audit events in the business transaction and use [usage](usage.md) for billing.

## TypeScript setup

The first conversation uses TypeScript 5.9, `strict`, `NodeNext` and matching
`@types/node`. With strict peer resolution include `@ai-sdk/provider-utils@^5.0.96`
for AI SDK attachment validation. See [package setup](#choose-your-packages)
or [test a local build](../../CONTRIBUTING.md#try-the-package-in-another-project).

## Compatibility before 1.0

The [context guide](context.md) explains how to supply message pairs and store checkpoints.
Internal files are excluded from package exports.
Detailed routing decisions in `turn.trace` are experimental. Use `onEvent` for lifecycle notifications. The versioned
thread format has a separate [storage contract](store-recipes.md#json-storage).

The [API reports](../../test/api/) list the status of every entry point.

## Choose your packages

Start with `@agent-inside/core`. Install any extensions at the same exact
version as Core.

| Integration | Add to Core | Additional dependencies |
| --- | --- | --- |
| MCP over HTTP | [`@agent-inside/mcp`](mcp.md) | None. Install Zod if your tool schemas use it. |
| Personal tokens or OAuth | [`@agent-inside/auth`](../../sdk/typescript/auth/) | Your verifier for OAuth |
| Cloudflare authorization Worker | [`@agent-inside/auth/cloudflare`](../../sdk/typescript/auth/README.md#cloudflare-workers) | Private Service Binding |
| OpenTelemetry | [`@agent-inside/otel`](../../sdk/typescript/otel/) | `@opentelemetry/api@^1.10.0` |

Check the imports you use for additional dependencies.

| Core import | Install alongside Core |
| --- | --- |
| Root with a direct provider, `/client`, `/provider`, `/tools` | Nothing |
| `/cloudflare` | `zod@^4.5.4` |
| Root with an AI SDK model, `/ai-sdk`, `/vercel` | `ai@^7.1.15` and `zod@^4.5.4` |
| `/openrouter` | AI SDK 7, Zod 4 and [OpenRouter peers](providers/openrouter.md) |

Tool schemas in the root API use Standard Schema and Standard JSON Schema. Install Zod 4 when your tools use Zod.
