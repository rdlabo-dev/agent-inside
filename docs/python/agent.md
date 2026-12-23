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
        if result.status == "completed":
            print(result.output)

asyncio.run(main())
```

Save as `chat.py` and run `python chat.py` on Python 3.12+. The answer should include 19:00 and 20:00.

| Option | When to use it |
| --- | --- |
| `model` | Required for chat. Forms call the action directly. |
| `tools` | A list of decorated functions. Supply only the operations this agent needs. |
| `reviewer` | The chat model reviews calls by default. [Choose another model](models.md#choose-a-separate-reviewer). |
| `version` | Identify the stored contract. Required for actions. |

<a id="async-run"></a>

## async agent.run()

Check `result.status` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | Display the offer and ask for a decision, including when terms change. |
| `executed` | Show the public confirmation in `output` and reload the record. |
| `rejected` | The person declined. Leave the record unchanged. |
| `not_executed` | The service confirmed no write occurred. Refresh before proposing a change. |
| `outcome_unknown` | [Verify the original receipt](../guides/recovery.md#verify-the-receipt) before retrying. |

Catch `AgentError` from `agent_inside` and check `reason` and `limit_reason`. Application exceptions propagate separately. [Choose a recovery step](../guides/recovery.md#stopped-turns) before retrying a write.

<a id="thread"></a>

Check `result.status` before using a result. The type checker knows that `completed` has the requested output type and `pending` has a string `action_id`, summary, changes and expiry. Only `executed` confirms a write. [Handle a pending offer](#approval-and-recovery) or [verify an uncertain outcome](../guides/recovery.md).

## Follow-up questions

Pass `storage` to save the conversation, including read-only turns. Omit `thread_id` to start a conversation. For follow-ups, pass the UUID returned in `thread_id`. Scope storage to the authenticated user and resource on every call. Sharing an agent is safe only when its tools and context also respect that scope.

```python
first = await agent.run("Which times are available for four tonight?", storage=storage)
if first.thread_id:
    next_turn = await agent.run("What about six?", thread_id=first.thread_id, storage=storage)
    print(next_turn.output)
```

For a single read-only turn, omit `storage`. If the app already manages history, pass question and answer pairs as `prior`. These pairs inform only the initial turn. With storage, the SDK saves the new question and answer without copying the supplied pairs into the thread. A follow-up with `thread_id` reads its own history and cannot accept `prior`.

## Approval and recovery

Use the [agent configured with your booking action](approval.md#request-approval-from-chat). Your app supplies the authenticated guest’s `context` and scoped `storage`.

```python
result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

When `status` is `pending`, show the guest the full offer, including warnings and expiry. Save the thread ID and displayed `action_id` for recovery. Run **only the branch the guest chooses** with fresh access to the same booking.

**On Approve**

```python
if result.status == "pending" and result.action_id is not None:
    result = await agent.run(action_id=result.action_id, action="approve", context=context, storage=storage)
```

**On Reject**

```python
if result.status == "pending" and result.action_id is not None:
    result = await agent.run(action_id=result.action_id, action="reject", context=context, storage=storage)
```

If approval returns `pending` again, [show the new terms and ask again](approval.md#confirm-or-decline). Only `executed` confirms the write.

Use `agent.run(question, thread_id=thread_id, context=context, storage=storage)` for a follow-up and `await agent.restore(thread_id, context=context, storage=storage)` for recovery.

If the outcome is uncertain, [verify the original receipt](../guides/recovery.md#verify-the-receipt).

<a id="async-handle"></a>

## async agent.handle()

`await agent.handle(scope, receive, send, context=context, storage=storage)` serves an ASGI request. Use one [HTTP endpoint](../guides/http.md) for chat, approval and recovery. Decisions and recovery make no model calls.

[Python reference](../reference/python.md#agent) · [Context and history](../guides/context.md) · [Files and typed replies](inputs.md)
