# Agent API reference (Python)

## Agent()

| Parameter | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `model` | [Object with `generate`](python-models.md#what-model-accepts) or [three models](../python/agent.md#route-questions-by-difficulty) | Yes | — | Generate a response or propose calls. |
| `router` | [Object with `generate`](python-models.md#how-the-sdk-selects-a-model) | No | `routine` with three tiers | Choose which tier handles each question. Omit for a single model. |
| `tools` | Sequence of decorated functions | No | Empty | Register only the operations this agent needs. |
| `plugins` | Sequence of `AgentPlugin` objects | No | Empty | [Adjust a model request](../python/agent.md#adjust-the-next-model-request) with [trusted local hooks](plugins.md). |
| `limits["max_steps"]` | Integer from 1 to 255 | No | 5 | [Steps per question](../python/agent.md#limit-steps-per-question), including corrections. If the last step ends in a completed or duplicate lookup, the model gets one extra reply without tools. |
| `version` | string | With actions | None | Identify the stored contract. |
| `logger` | [Logger](logging.md) | No | None | Record diagnostic events. |

## async agent.run()

Pass the question followed by any keyword arguments. See [context and history](context.md) for what the model sees.

| Parameter | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `question` | string | Question turn | — | User’s message. |
| `context` | App-defined | If tools need it | None | Pass values established by the app, current permissions and services to the tools. |
| `storage` | [Thread storage](../python/storage.md) | Actions or saved threads | None | Save turns under the current caller. |
| `new_thread_id` | UUID string | No | Generated with storage | [Recover a first reply](../python/storage.md#recover-a-missing-first-reply). Requires storage. Omit `thread_id`. |
| `thread_id` | UUID string | Follow-up | New thread with storage | [Continue a saved conversation](../python/agent.md#run-the-agent). |
| `instructions` | string | No | None | Trusted app guidance for this turn. |
| `ephemeral` | JSON object | No | None | Model-visible facts for this turn. |
| `files` | [Attachments](../python/agent.md#attach-images-and-pdfs) | No | Empty | Send files in order. |
| `output` | Python type | No | Text | Request a [typed reply](../python/agent.md#get-a-typed-response). |
| `token_budget` | Integer | No | No custom budget | Check available tokens before each classification or generation request. |
| `preview` | Boolean | No | `True` | Require human approval. Only the host may change this. |
| `approval_timeout_ms` | Integer | No | 900000 | Positive lifetime in milliseconds per proposal. |

### Approve or reject a proposal

Omit the question. Supply only these fields and the same scoped `storage` and fresh `context`. An agent needs a registered action to [accept a decision](../python/approval.md#request-approval-in-chat).

| Parameter | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `action_id` | string | Yes | — | Use the ID of the displayed proposal. |
| `action` | string | Yes | — | Send `approve` or `reject` after a choice. |

## agent.stream()

Use the same question and options as `agent.run()`. Send approval decisions through `agent.run()`. Calling `agent.stream()` starts the turn immediately and returns a `StreamResult` with three members.

- Iterate over `stream` for [progress, text and reset events](../python/agent.md#track-the-agent-loop). Text is provisional. Turns with authorized actions, structured output or attachments withhold text until the final result.
- Await `result` to get the outcome, even when the stream emits no text. A provider disconnect before its finish signal fails the turn.
- Await `close()` to cancel and wait for cleanup if you stop reading early. Cancellation cannot undo a write that has already started.

## Result

Check `result.status` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | [Show the proposal and ask for a decision](../python/approval.md#approve-or-reject). |
| `executed` | Show the public confirmation in `output` and reload the record. |
| `rejected` | The person declined. Leave the record unchanged. |
| `not_executed` | The service confirmed no write occurred. Refresh before proposing a change. |
| `outcome_unknown` | [Verify the original receipt](errors.md#when-the-outcome-is-unknown) before retrying. |

| Attribute | Type | Availability |
| --- | --- | --- |
| `status` | string | Always. See the six statuses above. |
| `usage` | Usage | [Model requests and reported tokens](../python/agent.md#log-calls-and-token-usage) for this call only. |
| `thread_id` | string | When a thread ID is returned for storage. |
| `output` | Text or typed answer | `completed` gives the answer. `executed`, `rejected` and `not_executed` give receipt text. |
| `action_id` | string | Pending proposal, receipt or `outcome_unknown`. |
| `tool_id` | string | Pending proposal only. Identifies the tool definition. |
| `summary` | string | Pending proposal only. |
| `changes` | Object | Pending proposal only. |
| `warnings` | List of strings | Optional on a pending proposal. |
| `expires_at` | Integer | Pending proposal only. Unix time in milliseconds. |

## Handle a stopped turn

Catch `AgentError` from `agent_inside` and check `reason` and `limit_reason`. Application exceptions propagate separately. [Choose a recovery step](errors.md#when-a-turn-stops) before retrying a write.

## async agent.restore()

`await agent.restore(thread_id, context=context, storage=storage)` returns the [saved conversation and latest result](../python/agent.md#retrieve-a-conversation). Supply `context` when required by the tools.

To restore a structured answer from `run` or `stream`, pass its object schema in `output`. The schema must accept the saved JSON without changing its value. A plain text reply, an older reply without a record of structured output, or incompatible data causes `thread_conflict`. Omit `output` to read the saved reply as text. This option only affects `completed` replies.

## async agent.handle()

Serve questions, decisions and restore requests through one [authenticated HTTP endpoint](../examples/http.md).

`await agent.handle(scope, receive, send, context=context, storage=storage)` sends the response and returns `None`.

| Required ASGI argument | Type | Purpose |
| --- | --- | --- |
| `scope` | Dictionary | HTTP request metadata. |
| `receive` | Async callable | Read request events. |
| `send` | Async callable | Send response events. |

The host options are `context`, `storage`, `instructions`, `ephemeral`, `token_budget`, `preview` and `approval_timeout_ms` with the [same defaults as a question](#async-agentrun).

[Python reference](python.md#agent)
