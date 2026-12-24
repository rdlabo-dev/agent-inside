# Agent API reference · TypeScript

## createAgent()

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `model` | [Language model](typescript-models.md#what-model-accepts) or [three models](../typescript/agent.md#route-questions-by-difficulty) | Yes | — | Generate a response or propose calls. |
| `tools` | Named tool map | No | Empty | Register only the operations this agent needs. |
| `reviewer` | [Language model, decision model or `DecisionProvider`](../typescript/agent.md#choose-a-reviewer) | No | `model.reviewer` or `model` | With routing, `routine` supplies the default reviewer. Check proposed calls and, when actions are available, check replies for false claims of completed changes. |
| `version` | string | With actions | None | Identify the stored contract. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record diagnostics. |

<a id="async-run"></a>

## async agent.run()

Pass a question and an options object when needed. See [context and history](../guides/context.md) for what the model sees.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `question` | string | Question turn | — | User’s message. |
| `context` | App-defined | If tools need it | None | Supply current permissions and services. |
| `storage` | [Thread storage](../typescript/storage.md) | Actions or saved threads | None | Save turns under the current caller. |
| `threadId` | UUID string | Follow-up | New thread with storage | [Continue a saved conversation](../typescript/storage.md#save-and-reopen-a-conversation). |
| `prior` | `readonly (readonly [string, string])[]` | No | Empty | [App history](../typescript/storage.md#start-with-history-your-app-already-has) for the first turn only. Omit `threadId`. |
| `instructions` | string | No | None | Trusted app guidance for this turn. |
| `ephemeral` | JSON object | No | None | Model-visible facts for this turn. |
| `files` | [Attachments](../typescript/agent.md#files) | No | Empty | Send files in order. |
| `output` | Object schema | No | Text | Request a [typed reply](../typescript/agent.md#output). |
| `onProgress` | Callback | No | None | Receive `compress`, `generate`, `review` or `read`. |
| `tokenBudget` | Integer | No | No custom budget | Limit tokens for classification, generation and review. |
| `preview` | Boolean | No | `true` | Require human approval. Only the host may change this. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `signal` | AbortSignal | No | None | Request cancellation. |

### Decisions

Omit the question. Supply only these fields and the same scoped `storage` and fresh `context` (and optionally `signal`). An agent needs a registered action to [accept a decision](../typescript/approval.md#request-approval-from-chat).

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `actionId` | string | Yes | — | Use the ID of the displayed offer. |
| `action` | string | Yes | — | Send `approve` or `reject` after a choice. |

## Result

Check `result.status` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | [Show the offer and ask for a decision](../typescript/approval.md#confirm-or-decline). |
| `executed` | Show the public confirmation in `output` and reload the record. |
| `rejected` | The person declined. Leave the record unchanged. |
| `not_executed` | The service confirmed no write occurred. Refresh before proposing a change. |
| `outcome_unknown` | [Verify the original receipt](../guides/recovery.md#verify-the-receipt) before retrying. |

| Property | Type | Available when |
| --- | --- | --- |
| `status` | string | Always. See the six statuses above. |
| `threadId` | string | When a thread ID is returned for storage. |
| `output` | Text or typed answer | `completed` gives the answer. `executed`, `rejected` and `not_executed` give receipt text. |
| `actionId` | string | Pending offer or receipt. |
| `toolId` | string | Pending offer only. Identifies the action definition. |
| `summary` | string | Pending offer only. |
| `changes` | Object | Pending offer only. |
| `warnings` | List of strings | Optional on a pending offer. |
| `expiresAt` | Integer | Pending offer only. Unix time in milliseconds. |

## Handle a stopped turn

Catch `AgentError` from `@agent-inside/core` and check `reason` and `limitReason`. Application exceptions propagate separately. [Choose a recovery step](../guides/recovery.md#stopped-turns) before retrying a write.

## async agent.restore()

`await agent.restore(threadId, { context, storage })` returns the [saved conversation and latest result](../typescript/storage.md#save-and-reopen-a-conversation). Supply `context` when required by the tools.

<a id="async-handle"></a>

## async agent.handle()

Serve questions, decisions and restore requests through one [authenticated HTTP endpoint](../guides/http.md).

`return agent.handle(request, { context, storage })` takes a Fetch `request` and returns a `Promise<Response>`.

The host options are `context`, `storage`, `instructions`, `ephemeral`, `tokenBudget`, `preview` and `approvalTimeoutMs` with the [same defaults as a question](#async-run).

[TypeScript reference](@agent-inside.core.md#createagent)
