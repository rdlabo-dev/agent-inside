# Agent · TypeScript

An agent connects a model to the [tools](tools.md) your app makes available. A guest can ask about tables in their own words. The model extracts the party size and your restaurant’s lookup supplies the answer.

## Ask about available tables

The guest first asks about four seats, then changes the party size to six. Your app supplies `storage` scoped to this guest so the agent can interpret the follow-up. Call `await checkAvailability(storage)` in your app.

The model uses the server’s `OPENAI_API_KEY`. Hosted requests may incur charges.

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent, tool, type ThreadStorage } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const model = openai('gpt-4.1')
const agent = createAgent({ model, tools: { tables } })

export async function checkAvailability(storage: ThreadStorage) {
  const result = await agent.run('Which times are available for four tonight?', { storage })
  if (result.status === 'completed') console.log(result.output)
  if (result.status === 'completed' && result.threadId) {
    const next = await agent.run('What about six?', { threadId: result.threadId, storage })
    if (next.status === 'completed') console.log(next.output)
  }
}
```

The first reply should include 19:00 and 20:00. The second should offer only 20:00.

### How the agent answers

`createAgent({ model, tools: { tables } })` gives the model access to one lookup. For the first question, the model proposes calling `tables` with four guests. After review, the SDK runs the lookup and the model uses the returned times to write the reply.

When `result.status` is `completed`, `result.output` contains that reply.

<a id="thread"></a>

## Continue a conversation

The first call starts a conversation. The SDK saves the exchange in `storage` and returns `threadId`. The second call passes that ID and the same store, so “What about six?” refers to tonight’s table search. There is no need to load history before asking a follow-up.

### Start with history your app already has

If the app already manages history, pass question and answer pairs as `prior`. These pairs inform only the initial turn. With storage, the SDK saves the new question and answer without copying the supplied pairs into the thread. A follow-up with `threadId` reads its own history and cannot accept `prior`.

## API reference

### createAgent()

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `model` | [Language model](models.md#what-model-accepts) or [three models](models.md#route-questions-by-difficulty) | Yes | — | Generate a response or propose calls. |
| `tools` | Named tool map | No | Empty | Register only the operations this agent needs. |
| `reviewer` | [Language model, decision model or `DecisionProvider`](models.md#choose-a-reviewer) | No | `model.reviewer` or `model` | With routing, `routine` supplies the default reviewer. Check proposed calls and, when actions are available, check replies for false claims of completed changes. |
| `version` | string | With actions | None | Identify the stored contract. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record diagnostics. |

<a id="async-run"></a>

### async agent.run()

Pass a question and an options object when needed. See [context and history](../guides/context.md) for what the model sees.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `question` | string | Question turn | — | User’s message. |
| `context` | App-defined | If tools need it | None | Supply current permissions and services. |
| `storage` | [Thread storage](storage.md) | Actions or saved threads | None | Save turns under the current caller. |
| `threadId` | UUID string | Follow-up | New thread with storage | Continue a saved conversation. |
| `prior` | Pairs of strings | No | Empty | Seed a first turn with questions and replies. |
| `instructions` | string | No | None | Trusted app guidance for this turn. |
| `ephemeral` | JSON object | No | None | Model-visible facts for this turn. |
| `files` | [Attachments](inputs.md#files) | No | Empty | Send files in order. |
| `output` | Object schema | No | Text | Request a [typed reply](inputs.md#output). |
| `onProgress` | Callback | No | None | Receive `compress`, `generate`, `review` or `read`. |
| `tokenBudget` | Integer | No | No custom budget | Limit generation and review tokens. |
| `preview` | Boolean | No | `true` | Require human approval. Only the host may change this. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `signal` | AbortSignal | No | None | Request cancellation. |

#### Decisions

Omit the question. Supply only these fields and the same scoped `storage` and fresh `context` (and optionally `signal`). An agent needs a registered action to [accept a decision](approval.md#request-approval-from-chat).

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `actionId` | string | Yes | — | Use the ID of the displayed offer. |
| `action` | string | Yes | — | Send `approve` or `reject` after a choice. |

### Result

Check `result.status` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | [Show the offer and ask for a decision](approval.md#confirm-or-decline). |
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

### Handle a stopped turn

Catch `AgentError` from `@agent-inside/core` and check `reason` and `limitReason`. Application exceptions propagate separately. [Choose a recovery step](../guides/recovery.md#stopped-turns) before retrying a write.

### async agent.restore()

`await agent.restore(threadId, { context, storage })` returns the [saved conversation and latest result](storage.md#save-and-reopen-a-conversation). Supply `context` when required by the tools.

<a id="async-handle"></a>

### async agent.handle()

Serve questions, decisions and restore requests through one [authenticated HTTP endpoint](../guides/http.md).

`return agent.handle(request, { context, storage })` takes a Fetch `request` and returns a `Promise<Response>`.

The host options are `context`, `storage`, `instructions`, `ephemeral`, `tokenBudget`, `preview` and `approvalTimeoutMs` with the [same defaults as a question](#async-run).

[TypeScript reference](../reference/@agent-inside.core.md#createagent)
