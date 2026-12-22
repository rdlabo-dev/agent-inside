# Agent · Python

An agent uses a model to answer questions and call tools. This example uses a [configured model](models.md) and your app’s [tables function](README.md#read) inside an async handler.

## run

```python
from agent_inside import Agent

agent = Agent(model, tools=[tables])
result = await agent.run("Which times are available for four?")
if result.finish_reason == "completed":
    print(result.text)
```

With read-only tools, `run` creates no thread, even with storage. Pass authorized question and answer pairs as `prior` to reuse app history.

For an agent with actions, supply storage and a contract version. Each `agent.run` starts a thread, even for a question. A completed turn alone cannot confirm a write. Check `result.action_status`.

## thread

```python
thread = agent.thread()
await thread.run("A table for four?")
await thread.run("How about six?")
```

A thread keeps history in memory by default. With storage, reopen it using `agent.thread(id=id)`. Scope storage to the authenticated owner and resource, and rebuild context on every request. [Shared storage](../../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance) lets another instance resume at a saved boundary. In-flight model calls cannot resume midway.

## Approval and recovery

For an action, pass the decision for the displayed offer to `await thread.resume(action_id=action_id, approved=approved)`. After a lost reply, use `await thread.restore()` before retrying. A [model-free agent](drafts.md#draft-a-change-in-an-existing-form) can propose a named action and reopen its thread by ID.

## handle

`await agent.handle(scope, receive, send, context=context)` serves an ASGI request. [HTTP](../guides/http.md) uses one authenticated POST route for chat, approval and recovery.

[Python reference](../api/python.md#agent) · [Conversation limits](../../BUILD.md#paging-and-conversation-limits)
