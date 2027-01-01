# Agent API reference (TypeScript)

## createAgent()

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `model` | [Language model](typescript-models.md#what-model-accepts) or [three models](../typescript/agent.md#route-questions-by-difficulty) | Yes | — | Generate a response or propose calls. |
| `router` | [Language model](typescript-models.md#how-the-sdk-selects-a-model) | No | `routine` with three tiers | Choose which tier handles each question. Omit for a single model. |
| `tools` | Named tool map | No | Empty | Register only the operations this agent needs. |
| `plugins` | Array of `AgentPlugin` objects | No | Empty | [Adjust a model request](../typescript/agent.md#adjust-the-next-model-request) with [trusted local hooks](plugins.md). |
| `limits.maxSteps` | Integer from 1 to 255 | No | 5 | [Steps per question](../typescript/agent.md#limit-steps-per-question), including corrections. If the last step ends in a completed or duplicate lookup, the model gets one extra reply without tools. |
| `version` | string | With actions | None | Identify the stored contract. |
| `logger` | [Logger](logging.md) | No | None | Record diagnostic events. |

## async agent.run()

Pass the question as the first argument and an object containing any of the following properties as the second. See [context and history](context.md) for what the model sees.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If tools need it | None | Pass values established by the app, current permissions and services to the tools. |
| `storage` | [Thread storage](../typescript/storage.md) | Actions or saved threads | None | Save turns under the current caller. |
| `newThreadId` | UUID string | No | Generated with storage | [Recover a first reply](../typescript/storage.md#recover-a-missing-first-reply). Requires storage. Omit `threadId`. |
| `threadId` | UUID string | Follow-up | New thread with storage | [Continue a saved conversation](../typescript/agent.md#run-the-agent). |
| `instructions` | string | No | None | Trusted app guidance for this turn. |
| `ephemeral` | JSON object | No | None | Give the model [facts to consider](../typescript/agent.md#give-the-model-information-from-your-app) for this question. |
| `files` | [Attachments](../typescript/agent.md#attach-images-and-pdfs) | No | Empty | Send files in order. |
| `output` | Object schema | No | Text | Request a [typed reply](../typescript/agent.md#get-a-typed-response). |
| `tokenBudget` | Integer | No | No custom budget | Check available tokens before each classification or generation request. |
| `preview` | Boolean | No | `true` | Require human approval. Only the host may change this. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per proposal. |
| `signal` | AbortSignal | No | None | Request cancellation. |

### Approve or reject a proposal

Omit the question. Supply only these fields and the same scoped `storage` and fresh `context` (and optionally `signal`). An agent needs a registered action to [accept a decision](../typescript/approval.md#request-approval-in-chat).

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `actionId` | string | Yes | — | Use the ID of the displayed proposal. |
| `action` | string | Yes | — | Send `approve` or `reject` after a choice. |

## agent.stream()

Use the same question and options as `agent.run()`. Send approval decisions through `agent.run()`. Calling `agent.stream()` starts the turn immediately and returns a `StreamResult` with three members.

- Iterate over `stream` for [progress, text and reset events](../typescript/agent.md#track-the-agent-loop). Text is provisional. Turns with authorized actions, structured output or attachments withhold text until the final result.
- OpenAI Responses messages marked `commentary` are excluded. When a message starts without a phase, its text waits until the item closes so that a late `commentary` label can still exclude it.
- Await `result` to get the outcome, even when the stream emits no text. A provider disconnect before its finish signal fails the turn.
- Await `close()` to cancel and wait for cleanup if you stop reading early. Cancellation cannot undo a write that has already started.

## Result

Check the `status` of the result from `agent.run()` to decide what to do next. If the call throws, check the [stop reason](errors.md#when-a-turn-stops).

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | [Show the proposal and ask for a decision](../typescript/approval.md#request-approval-in-chat). |
| `executed` | Show the public confirmation in `output` and reload the record. |
| `rejected` | The person declined. Leave the record unchanged. |
| `not_executed` | The service confirmed no write occurred. Refresh before proposing a change. |
| `outcome_unknown` | [Verify the original receipt](errors.md#when-the-outcome-is-unknown) before retrying. |

| Property | Type | Availability |
| --- | --- | --- |
| `status` | string | Always. See the six statuses above. |
| `usage` | Usage | [Model requests and reported tokens](../typescript/agent.md#log-calls-and-token-usage) for this call only. |
| `threadId` | string | When a thread ID is returned for storage. |
| `output` | Text or typed answer | `completed` gives the answer. `executed`, `rejected` and `not_executed` give receipt text. |
| `actionId` | string | Pending proposal, receipt or `outcome_unknown`. |
| `toolId` | string | Pending proposal only. Identifies the tool definition. |
| `summary` | string | Pending proposal only. |
| `changes` | Object | Pending proposal only. |
| `warnings` | List of strings | Optional on a pending proposal. |
| `expiresAt` | Integer | Pending proposal only. Unix time in milliseconds. |

## Handle a stopped turn

Catch `AgentError` from `@agent-inside/core` and check `reason` and `limitReason`. Application exceptions propagate separately. [Choose a recovery step](errors.md#when-a-turn-stops) before retrying a write.

## async agent.restore()

`await agent.restore(threadId, { context, storage })` returns the [saved conversation and latest result](../typescript/agent.md#retrieve-a-conversation). Supply `context` when required by the tools.

To restore a structured answer from `run` or `stream`, pass its object schema in `output`. The schema must accept the saved JSON without changing its value. A plain text reply, an older reply without a record of structured output, or incompatible data causes `thread_conflict`. Omit `output` to read the saved reply as text. This option only affects `completed` replies.

## async agent.handle()

Serve questions, decisions and restore requests through one [authenticated HTTP endpoint](../examples/http.md).

`return agent.handle(request, { context, storage })` takes a Fetch `request` and returns a `Promise<Response>`.

The host options are `context`, `storage`, `instructions`, `ephemeral`, `tokenBudget`, `preview` and `approvalTimeoutMs` with the [same defaults as a question](#async-agentrun).

[TypeScript reference](@agent-inside.core.md#createagent)
