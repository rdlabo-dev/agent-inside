# Agent · TypeScript

An agent gives a model access to your tools. These examples use a [configured model](models.md) and a [public lookup called `tables`](README.md#read).

## async run

Use `agent.run` for one turn. The model can respond directly, ask for more information or propose a tool call.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { tables } })
const result = await agent.run('Which times are available for four?')
if (result.finishReason === 'completed') console.log(result.text)
```

### Reading the result

Check `result.finishReason` before using the answer.

| Value | What to do |
| --- | --- |
| `completed` | Read `text` or the [typed output](models.md#request-a-typed-reply). For a write, check `result.actionStatus`. |
| `interrupted` | Show the preview and wait for a decision. |
| `outcome_unknown` or `thread_conflict` | [Recover the operation](../concepts/recovery.md) before another attempt. |
| `limit`, `max_steps` or `error` | Handle the stop without assuming the task succeeded. |

A declined action can finish a turn successfully. Only `actionStatus` equal to `completed` confirms a completed write.

## thread

Use the same thread when the next question depends on the previous one.

```ts
const thread = agent.thread()
await thread.run('Which times are available for four tonight?')
const followUp = await thread.run('What about six?')
```

With the sample lookup, the first answer should mention 19:00 and 20:00. The follow-up still refers to tonight’s availability. Only 20:00 fits six.

### When is a thread saved?

| Call | Lifetime |
| --- | --- |
| `agent.run` with reads only | No thread, even with storage. Pass authorized question and answer pairs as `prior` to use app history. |
| `thread.run` | In memory by default. Configure storage to reopen the conversation later. |
| `agent.run` with actions available | A new thread on every call, even for a question. Requires durable storage and a contract version. |

Reopen with `agent.thread({ id })`. Scope [shared storage](../../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance) to the authenticated owner and resource. Rebuild authorized tools and context for each request. A saved thread resumes at a saved boundary. An interrupted model call cannot resume midway.

## Approval and recovery

For an action, bind the decision to the ID of the offer the user saw.

```ts
await thread.resume({ actionId, approved }, { context })
```

If the connection drops, call `await thread.restore({ context })` before retrying. A [model-free agent](drafts.md#draft-a-change-in-an-existing-form) can propose a change and reopen its thread by ID.

## async handle

`return agent.handle(request, { context })` serves a Fetch request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery.

[TypeScript reference](../api/@agent-inside.core.md#createagent) · [Conversation limits](../../BUILD.md#paging-and-conversation-limits)
