# Agent · Python

An agent lets a model call your tools. Here the model gets the party size from the question and `tables` supplies the available times.

## Agent()

Set `OPENAI_API_KEY` on the server. Running this example makes paid requests.

```sh
python -m pip install agent-inside openai
```

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside.providers import create_openai
from agent_inside import Agent, tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

async def main():
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model, tools=[tables])
        result = await agent.run("Which times are available for four tonight?")
        if result.finish_reason == "completed":
            print(result.text)

asyncio.run(main())
```

Save as `chat.py` and run `python chat.py` on Python 3.12+. The answer should include 19:00 and 20:00.

| Option | When to use it |
| --- | --- |
| `model` | Use a model with tool calling. Omit it for form proposals and recovery. |
| `tools` | A list of decorated functions. Supply only the operations this agent needs. |
| `reviewer` | The chat model reviews calls by default. [Choose another model](models.md#choose-a-separate-reviewer). |
| `storage` | Reopen conversations across requests. Actions require durable storage. |
| `version` | Identify the stored contract. Required for actions. |

<a id="async-run"></a>

## async agent.run()

Run one turn. Check `result.finish_reason` before using the answer.

| Value | What to do |
| --- | --- |
| `completed` | Read `text` or the typed `output`. For a write, check `result.action_status`. |
| `pending` | Show the preview and wait for a decision. |
| `outcome_unknown` or `thread_conflict` | Check the saved state before retrying. |
| `limit` | Check [`result.limit_reason`](../guides/context.md#limits) when available before retrying. |
| `max_steps` or `error` | Handle the stop without assuming the task succeeded. |

A declined action can finish a turn successfully. Only `action_status` equal to `completed` confirms a completed write.

<a id="thread"></a>

## agent.thread()

`agent.thread()` starts a conversation. An agent without a model can only reopen a saved conversation.

### async thread.run()

Use the same thread for follow-up questions. Run this inside the `async with` block while the client is open.

```python
thread = agent.thread()
await thread.run("Which times are available for four tonight?")
follow_up = await thread.run("What about six?")
```

The first answer should include 19:00 and 20:00. Only 20:00 fits six.

### When is a thread saved?

| Call | Lifetime |
| --- | --- |
| `agent.run` with reads only | No thread, even with storage. Pass question and answer pairs as `prior` for app history. Supplying `prior` to `thread.run` returns `thread_conflict`. |
| `thread.run` | In memory by default. Configure storage to reopen the conversation later. |
| `agent.run` with actions available | A new thread for a new message or form. Decisions and follow-ups reuse the saved thread. |

Reopen with `agent.thread(id=id)`. Scope storage to the authenticated owner and resource. Rebuild authorized tools and context for each request. An interrupted model call cannot resume midway.

## Approval and recovery

For [actions](approval.md#define-an-action), pass authorized context and storage on each request. Display the complete preview, then send the explicit decision with the ID the person saw. After a lost reply, read the latest saved state with `agent.restore`.

```python
result = await agent.run(message, context=context, storage=storage)
if result.finish_reason == "pending":
    approved = await confirm_in_app(result)
    return await agent.run({"approve" if approved else "reject": result.action_id}, context=context, storage=storage)
```

Use `agent.run({"threadId": thread_id, "question": question}, context=context, storage=storage)` for a follow-up and `await agent.restore(thread_id, context=context, storage=storage)` for recovery.

If the outcome is uncertain, [verify the original receipt](../guides/recovery.md#verify-the-receipt).

<a id="async-handle"></a>

## async agent.handle()

`await agent.handle(scope, receive, send, context=context)` serves an ASGI request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery. Without a model, the endpoint can resume or restore saved actions. Questions return `thread_conflict` (HTTP 409 for JSON).

[Python reference](../reference/python.md#agent) · [Context and history](../guides/context.md) · [Files and typed replies](inputs.md)
