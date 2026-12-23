# Agent · TypeScript

An agent lets a model call your tools. Here the model gets the party size from the question and `tables` supplies the available times.

## createAgent()

Set `OPENAI_API_KEY` on the server. Running this example makes paid requests.

```sh
npm install @agent-inside/core @ai-sdk/openai zod
```

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent, tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const model = openai('gpt-4.1')
const agent = createAgent({ model, tools: { tables } })
const result = await agent.run('Which times are available for four tonight?')
if (result.finishReason === 'completed') console.log(result.text)
```

Save as `chat.mjs` and run `node chat.mjs` on Node.js 24. The answer should include 19:00 and 20:00.

| Option | When to use it |
| --- | --- |
| `model` | Use a model with tool calling. Omit it for form proposals and recovery. |
| `tools` | A named object of tools. Supply only the operations this agent needs. |
| `reviewer` | The chat model reviews calls by default. [Choose another model](models.md#choose-a-separate-reviewer). |
| `storage` | Reopen conversations across requests. Actions require durable storage. |
| `version` | Identify the stored contract. Required for actions. |

<a id="async-run"></a>

## async agent.run()

Run one turn. Check `result.finishReason` before using the answer.

| Value | What to do |
| --- | --- |
| `completed` | Read `text` or the typed `output`. For a write, check `result.actionStatus`. |
| `pending` | Show the preview and wait for a decision. |
| `outcome_unknown` or `thread_conflict` | Check the saved state before retrying. |
| `limit` | Check [`result.limitReason`](../guides/context.md#limits) when available before retrying. |
| `max_steps` or `error` | Handle the stop without assuming the task succeeded. |

A declined action can finish a turn successfully. Only `actionStatus` equal to `completed` confirms a completed write.

<a id="thread"></a>

## agent.thread()

`agent.thread()` starts a conversation. An agent without a model can only reopen a saved conversation.

### async thread.run()

Use the same thread for follow-up questions.

```ts
const thread = agent.thread()
await thread.run('Which times are available for four tonight?')
const followUp = await thread.run('What about six?')
```

The first answer should include 19:00 and 20:00. Only 20:00 fits six.

### When is a thread saved?

| Call | Lifetime |
| --- | --- |
| `agent.run` with reads only | No thread, even with storage. Pass question and answer pairs as `prior` for app history. Supplying `prior` to `thread.run` returns `thread_conflict`. |
| `thread.run` | In memory by default. Configure storage to reopen the conversation later. |
| `agent.run` with actions available | A new thread for a new message or form. Decisions and follow-ups reuse the saved thread. |

Reopen with `agent.thread({ id })`. Scope storage to the authenticated owner and resource. Rebuild authorized tools and context for each request. An interrupted model call cannot resume midway.

## Approval and recovery

For [actions](approval.md#define-an-action), pass authorized context and storage on each request. Display the complete preview, then send the explicit decision with the ID the person saw. After a lost reply, read the latest saved state with `agent.restore`.

```ts
const result = await agent.run(message, { context, storage })
if (result.finishReason === 'pending') {
  const approved = await confirmInApp(result)
  const decision = approved ? { approve: result.actionId } : { reject: result.actionId }
  return agent.run(decision, { context, storage })
}
```

Use `agent.run({ threadId, question }, { context, storage })` for a follow-up and `agent.restore(threadId, { context, storage })` for recovery.

If the outcome is uncertain, [verify the original receipt](../guides/recovery.md#verify-the-receipt).

<a id="async-handle"></a>

## async agent.handle()

`return agent.handle(request, { context })` serves a Fetch request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery. Without a model, the endpoint can resume or restore saved actions. Questions return `thread_conflict` (HTTP 409 for JSON).

[TypeScript reference](../reference/@agent-inside.core.md#createagent) · [Context and history](../guides/context.md) · [Files and typed replies](inputs.md)
