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
if (result.status === 'completed') console.log(result.output)
```

Save as `chat.mjs` and run `node chat.mjs` on Node.js 24. The answer should include 19:00 and 20:00.

| Option | When to use it |
| --- | --- |
| `model` | Required for chat. Forms call the action directly. |
| `tools` | A named object of tools. Supply only the operations this agent needs. |
| `reviewer` | The chat model reviews calls by default. [Choose another model](models.md#choose-a-separate-reviewer). |
| `version` | Identify the stored contract. Required for actions. |

<a id="async-run"></a>

## async agent.run()

Check \`result.status\` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| \`completed\` | Read \`result.output\` for the reply or the typed answer. |
| \`pending\` | Display the offer and ask for a decision, including when terms change. |
| \`executed\` | Show the public confirmation in \`output\` and reload the record. |
| \`rejected\` | The person declined. Leave the record unchanged. |
| \`not_executed\` | The service confirmed no write occurred. Refresh before proposing a change. |
| \`outcome_unknown\` | [Verify the original receipt](../guides/recovery.md#verify-the-receipt) before retrying. |

Use \`try/catch\` around calls that can fail. A thread conflict, exhausted budget, step limit or invalid final answer raises a standard \`Error\`. Inspect the [turn log](../guides/context.md#observing-calls) for details. Application exceptions propagate. After a lost response, restore the thread before attempting another write.

<a id="thread"></a>

## Follow-up questions

Pass `storage` to save the conversation, including read-only turns. You can pass `threadId: undefined` for a new conversation and the returned ID for later turns. Scope storage to the authenticated user and resource on every call. Sharing an agent is safe only when its tools and context also respect that scope.

```ts
const first = await agent.run('Which times are available for four tonight?', { storage })
if (first.threadId) {
  const next = await agent.run('What about six?', { threadId: first.threadId, storage })
  console.log(next.output)
}
```

For a single read-only turn, omit `storage`. If the app already manages history, pass question and answer pairs as `prior`. These pairs inform only the initial turn. With storage, the SDK saves the new question and answer without copying the supplied pairs into the thread. A follow-up with `threadId` reads its own history and cannot accept `prior`.

## Approval and recovery

If you assemble tools at runtime and the registry can include actions, set `version` and pass scoped storage. The same agent can accept decisions and restore offers. A worker with no actions rejects both operations before opening storage.

For [actions](approval.md#define-an-action), pass authorized context and storage on each request. Display the complete preview, then send the explicit decision with the ID the person saw. After a lost reply, read the latest saved state with `agent.restore`.

```ts
const result = await agent.run(message, { context, storage })
if (result.status === 'pending') {
  const approved = await confirmInApp(result)
  const decision = approved ? { approve: result.actionId } : { reject: result.actionId }
  return agent.run({ ...decision, context, storage })
}
```

Use `agent.run(question, { threadId, context, storage })` for a follow-up and `agent.restore(threadId, { context, storage })` for recovery.

If the outcome is uncertain, [verify the original receipt](../guides/recovery.md#verify-the-receipt).

<a id="async-handle"></a>

## async agent.handle()

`return agent.handle(request, { context, storage })` serves a Fetch request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery. Decisions and recovery make no model calls.

[TypeScript reference](../reference/@agent-inside.core.md#createagent) · [Context and history](../guides/context.md) · [Files and typed replies](inputs.md)
