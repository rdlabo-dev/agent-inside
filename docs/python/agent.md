# Agent · Python

An agent connects a model to the [tools](tools.md) your app makes available. A guest can ask about tables in their own words. The model extracts the party size and your restaurant’s lookup supplies the answer.

## Ask about available tables

Start with one read tool and a [model that supports tool calls](models.md#connect-a-model). This one-off question needs no storage.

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

The answer should include 19:00 and 20:00. Try asking for six guests. Only 20:00 should be available.

### Check the result before displaying it

Use `result.status` to decide what to show. For a `completed` turn, `result.output` contains the reply. A `pending` result asks the guest to review a change. See [all result fields](#result) for the other outcomes.

## Continue a conversation

Inside `main()`, replace the question and print block with the following snippets. Keep the model client open. Create one in-memory store for this guest.

<a id="thread"></a>

### Follow-up questions

Pass [`storage`](storage.md) to save the conversation, including read-only turns. Omit `thread_id` to start a conversation. For follow-ups, pass the UUID returned in `thread_id`. Scope storage to the authenticated user and resource on every call. Sharing an agent is safe only when its tools and context also respect that scope.

```python
from agent_inside import memory_storage

storage = memory_storage()
first = await agent.run("Which times are available for four tonight?", storage=storage)
if first.thread_id:
    next_turn = await agent.run("What about six?", thread_id=first.thread_id, storage=storage)
    print(next_turn.output)
```

The second reply should offer only 20:00. Agents with actions require storage even for a read.

### Start with history your app already has

If the app already manages history, pass question and answer pairs as `prior`. These pairs inform only the initial turn. With storage, the SDK saves the new question and answer without copying the supplied pairs into the thread. A follow-up with `thread_id` reads its own history and cannot accept `prior`.

### Reopen a conversation

Use `agent.restore()` to display the saved conversation and its latest result, even on a read-only agent. Reuse the same scoped storage. For private tools, also supply fresh authenticated context. The public lookup above needs only the store.

```python
if first.thread_id:
    saved = await agent.restore(first.thread_id, storage=storage)
    for message in saved.history:
        print(message["role"], message["content"])
```

`history` contains the [retained messages](../guides/context.md) in order. Each has a `role` (`user` or `assistant`) and text `content`. A pending request ends with the user's question. Display the offer using the result fields. Restore calls neither the model nor the tool.

## Approval and recovery

### Request a booking change

Use the [agent configured with your booking action](approval.md#request-approval-from-chat). Your app supplies the authenticated guest’s `context` and scoped `storage`.

```python
initial = await agent.run("Change my booking to four.", context=context, storage=storage)
```

When `initial.status` is `pending`, your app needs a decision. Show the target, changes, warnings and expiry, and save the thread and action IDs for recovery. Wait for the guest to choose Approve or Reject. Closing the dialog leaves the offer pending.

### Submit the guest’s decision

After the guest chooses, [submit the decision](approval.md#confirm-or-decline) with fresh access to the same booking. Use `agent.run(action_id=action_id, action=action, context=context, storage=storage)`. If the terms change, display the new offer and wait for a new decision. Only `executed` confirms the write.

Use `agent.run(question, thread_id=thread_id, context=context, storage=storage)` for a follow-up and `await agent.restore(thread_id, context=context, storage=storage)` for recovery.

### Recover after a disconnect

Check the [restored status](../guides/recovery.md#restore-the-operation). If the offer expired or the latest reply was too large to retain, `status` is `None` and the available history is still returned.

If the outcome is uncertain, [verify the original receipt](../guides/recovery.md#verify-the-receipt).

## Serve the agent over HTTP

Use one [HTTP endpoint](../guides/http.md) for questions, decisions and recovery. Authenticate each request and pass the caller’s context and storage to [`agent.handle()`](#async-handle). Decisions and recovery make no model calls.

## API reference

### Agent()

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `model` | [Chat model](models.md) | Yes | — | Generate a response or propose calls. |
| `tools` | Sequence of decorated functions | No | Empty | Register only the operations this agent needs. |
| `reviewer` | [Reviewer](models.md#choose-a-separate-reviewer) | No | Chat model | Review proposed calls. |
| `version` | string | With actions | None | Identify the stored contract. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record diagnostics. |

<a id="async-run"></a>

### async agent.run()

Pass a question and use keyword arguments for the options. See [context and history](../guides/context.md) for what the model sees.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `question` | string | Question turn | — | User’s message. |
| `context` | App-defined | If tools need it | None | Supply current permissions and services. |
| `storage` | [Thread storage](storage.md) | Actions or saved threads | None | Save turns under the current caller. |
| `thread_id` | UUID string | Follow-up | New thread with storage | Continue a saved conversation. |
| `prior` | Pairs of strings | No | Empty | Seed a first turn with questions and replies. |
| `instructions` | string | No | None | Trusted app guidance for this turn. |
| `ephemeral` | JSON object | No | None | Model-visible facts for this turn. |
| `files` | [Attachments](inputs.md#files) | No | Empty | Send files in order. |
| `output` | Python type | No | Text | Request a [typed reply](inputs.md#output). |
| `on_progress` | Callback | No | None | Receive `compress`, `generate`, `review` or `read`. |
| `token_budget` | Integer | No | No custom budget | Limit generation and review tokens. |
| `preview` | Boolean | No | `True` | Require human approval. Only the host may change this. |
| `approval_timeout_ms` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |

#### Decisions

Omit the question. Supply only these fields and the same scoped `storage` and fresh `context`. See [approval and recovery](#approval-and-recovery).

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `action_id` | string | Yes | — | Use the ID of the displayed offer. |
| `action` | string | Yes | — | Send `approve` or `reject` after a choice. |

### Result

Check `result.status` to decide what the app should do next.

| Status | What to do |
| --- | --- |
| `completed` | Read `result.output` for the reply or the typed answer. |
| `pending` | Display the offer and ask for a decision, including when terms change. |
| `executed` | Show the public confirmation in `output` and reload the record. |
| `rejected` | The person declined. Leave the record unchanged. |
| `not_executed` | The service confirmed no write occurred. Refresh before proposing a change. |
| `outcome_unknown` | [Verify the original receipt](../guides/recovery.md#verify-the-receipt) before retrying. |

| Property | Type | Available when |
| --- | --- | --- |
| `status` | string | Always. See the six statuses above. |
| `thread_id` | string | When a thread ID is returned for storage. |
| `output` | Text or typed answer | `completed` gives the answer. `executed`, `rejected` and `not_executed` give receipt text. |
| `action_id` | string | Pending offer or receipt. |
| `tool_id` | string | Pending offer only. Identifies the action definition. |
| `summary` | string | Pending offer only. |
| `changes` | Object | Pending offer only. |
| `warnings` | List of strings | Optional on a pending offer. |
| `expires_at` | Integer | Pending offer only. Unix time in milliseconds. |

### Handle a stopped turn

Catch `AgentError` from `agent_inside` and check `reason` and `limit_reason`. Application exceptions propagate separately. [Choose a recovery step](../guides/recovery.md#stopped-turns) before retrying a write.

### async agent.restore()

Pass the thread ID first, then `storage` and `context` as keyword arguments. Supply `context` when the tools require it. Restore returns `history` and the latest result. If only history is available, `status` is `None`. See [Reopen a conversation](#reopen-a-conversation).

<a id="async-handle"></a>

### async agent.handle()

`await agent.handle(scope, receive, send, context=context, storage=storage)` sends the response and returns `None`.

| Required ASGI argument | Type | Purpose |
| --- | --- | --- |
| `scope` | Dictionary | HTTP request metadata. |
| `receive` | Async callable | Read request events. |
| `send` | Async callable | Send response events. |

The host options are `context`, `storage`, `instructions`, `ephemeral`, `token_budget`, `preview` and `approval_timeout_ms` with the [same defaults as a question](#async-run).

[Python reference](../reference/python.md#agent) · [Context and history](../guides/context.md) · [Files and typed replies](inputs.md)
