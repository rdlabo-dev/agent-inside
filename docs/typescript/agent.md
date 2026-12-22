# Agent · TypeScript

An agent gives a model access to your tools. These examples use a [configured model](models.md) and a [public lookup called `tables`](README.md#read).

## createAgent()

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { tables } })
```

| Option | When to use it |
| --- | --- |
| `model` | Chat and structured replies. Omit it for [form proposals](drafts.md#draft-a-change-in-an-existing-form) and recovery. |
| `tools` | A named object of tools. Supply only the operations this agent needs. |
| `reviewer` | [Choose a separate reviewer](models.md#choose-a-separate-reviewer). Defaults to the chat model. |
| `storage` | Reopen conversations across requests. Actions require durable storage. |
| `version` | Identify the stored contract. Required for actions. |

<a id="async-run"></a>

## async agent.run()

Run one turn. Pass [context](../guides/context.md) or [files and an output schema](inputs.md) per request.

```ts
const result = await agent.run('Which times are available for four?')
if (result.finishReason === 'completed') console.log(result.text)
```

### Reading the result

Check `result.finishReason` before using the answer.

| Value | What to do |
| --- | --- |
| `completed` | Read `text` or the [typed output](inputs.md#request-a-typed-reply). For a write, check `result.actionStatus`. |
| `interrupted` | Show the preview and wait for a decision. |
| `outcome_unknown` or `thread_conflict` | [Recover the operation](../concepts/recovery.md) before another attempt. |
| `limit`, `max_steps` or `error` | Handle the stop without assuming the task succeeded. |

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
| `agent.run` with reads only | No thread, even with storage. Use [`prior`](../guides/context.md#conversation-history) for app history. |
| `thread.run` | In memory by default. Configure storage to reopen the conversation later. |
| `agent.run` with actions available | A new thread on every call, even for a question. |

Reopen with `agent.thread({ id })`. Scope [shared storage](../../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance) to the authenticated owner and resource. Rebuild authorized tools and context for each request. An interrupted model call cannot resume midway.

## Approval and recovery

These methods are available only on threads with actions.

### async thread.resume()

Submit the user's decision with the [action ID associated with the displayed offer](drafts.md#from-a-question-to-a-confirmed-change).

### async thread.restore()

[Check the last saved state](../concepts/recovery.md) before retrying a change after a lost reply.

<a id="async-handle"></a>

## async agent.handle()

`return agent.handle(request, { context })` serves a Fetch request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery.

[TypeScript reference](../api/@agent-inside.core.md#createagent) · [Conversation limits](../../BUILD.md#paging-and-conversation-limits)
