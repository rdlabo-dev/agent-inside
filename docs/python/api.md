# Python Agent API

Compare [conversation and recovery calls](../sdk-differences.md#shared-conversation-contract) across SDKs.

Start with the [table lookup](README.md#ask-about-a-table) for a runnable example.
Browse the [generated API index](reference.md) for all public imports.

## Create an agent

Use `model` inside [`async with connect() as model:`](README.md#ask-about-a-table) and reuse `tools` from that file.

```python
from agent_inside import Agent

agent = Agent(model, tools=tools)
```

Only `model` can be positional. Pass a [Chat Completions model](providers/README.md)
or a [custom provider](providers/README.md#implement-the-provider). The provider's `review` method checks proposals.

- `tools` registers [read functions](tools.md), writes and drafts together. Bind each to the caller’s authorized services.
- Set `enabled` on `@tool`. The predicate receives the private context and can be sync or async. Return literal `True` to expose the tool and permit dispatch. Check access to the specific record in the handler.
- Plain functions are reads. A preview identifies an action automatically. Mark writes without a preview with `@tool(kind=ToolKind.ACTION)` and [drafts](tools.md#draft-a-change) with `@tool(kind=ToolKind.PROPOSAL)`. Each name must be unique.
- Pass `storage=store` for [durable threads](conversations.md#recover-after-a-restart). To reuse one configuration with different stores, call `agent.threads(store)` on an agent created without storage.
- Every action takes a keyword-only `expected_version`. For writes, use
  `Agent(model, tools=tools, storage=store, version="booking-v1")` with a [locked row](confirmation.md). A separate journal is optional.
  Use `thread.run` or `thread.run_streamed` on this versioned agent. Direct
  runs and local threads can quote changes without offering writes.

## Methods

| Method | When to use it |
| --- | --- |
| `agent.run(question, **options)` | Ask once without saving history |
| `agent.run_streamed(question, **options)` | Iterate over progress and the final result |
| `agent.handle(request, **options)` | Serve [JSON or progress events](http.md) |
| `agent.threads(store, version=...)` | Attach [persistent storage](store-recipes.md) and a version for recovery and actions |
| `agent.thread(id=None)` | Start a [conversation](conversations.md) or reopen one by ID after checking access |
| `thread.run(question, **options)` | Continue with the handle’s ID |
| `thread.run_streamed(question, **options)` | Continue with progress events |
| `thread.pending(context=ctx)` | [Restore the approval screen](confirmation.md#restore-the-approval-screen). Returns an interrupt, unresolved marker or `None`. |
| `thread.resume(interrupt_id=..., approved=...)` | [Approve or decline a saved action](confirmation.md) |
| `thread.recover(run_id, **options)` | [Check a saved execution](execution.md) |
| `thread.discard(run_id, **options)` | Abandon an unfinished read or pending approval |

## Run options

### Agent.run

```python
result = await agent.run(
    question, context=None, instructions=None, output=None, prior=(),
    limits=None, ephemeral=None,
    steering=None, on_event=None, run_id=None,
)
```

Pass a question as text. All other arguments are keyword-only.
`agent.run` and `agent.run_streamed` skip conversation storage.
Use `agent.thread()` before the first turn to keep history.

| Option                                          | Purpose                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `context`                                       | Host services for this run. A keyword-only `context` parameter on a tool or preview receives this value.     |
| `instructions` | Trusted text for generation and review on this turn only. Keep private services in `context`. |
| `output`                                        | A [public result type](tools.md#validate-a-read-result) for the final model answer.                                             |
| `prior`                                         | Supply earlier `(question, answer)` pairs from this conversation.                                                               |
| `limits` | Set [per-run limits](invocation.md#set-limits-for-one-run) for generation, retries, time and tool calls. |
| `ephemeral` | Supply model-visible JSON data for this invocation. Keep private services in `context`. |
| `steering`                                      | Supply corrections during a run. See the [queue protocol](../../runtime/README.md#context-and-corrections).            |
| `on_event`, `run_id`                            | Observe progress and correlate events. A run ID identifies an invocation. Keep the run ID for recovery.                   |

A turn defaults to five generation attempts, including drafts, corrections
and transport retries. Set `limits={"max_steps": 0}` to skip model calls. A saved
approval can still resume. The maximum is `2**32 - 1`.

See [run options](invocation.md) and [per-user allowances](usage.md).

### Parallel reads

A model step allows one read by default. Pass `limits={"max_parallel_reads": 2}`
to `agent.run()` to allow two independent reads. Use a
positive integer up to `2**53 - 1` and choose a limit your services can
handle. Only independent reads can run together. The runtime checks the
entire batch before dispatch. An oversized batch consumes a step and
executes nothing.

### Structured answers

Pass a return type as `output` and read `result.output`. See [typed results](structured.md).

### Agent.handle

Use [Starlette](http.md) for JSON and server-sent events. For a custom screen, [select response fields](screen.md).

## Result

`result.thread_id` is `None` on a direct run. On a thread, save its ID for follow-ups. Check `result.status` before displaying `result.text`. A pending confirmation
has status `interrupted` and `finish_reason` of `confirmation_required`.
For failures, inspect `finish_reason`, `error_code` and `retry_after_ms`.
Use `run_id` to correlate the result with progress events.

Read `input_tokens`, `output_tokens`, `total_tokens` and `cost` from
`result.usage`. Each entry in `result.usage.calls` records a stage, tokens
and USD as a decimal string when known. `result.trace` contains ordered
runtime events. Keep these server-side. A missing value (`None`) means the amount is unknown.

## Completion and recovery

| `result.status` | What to do |
| --- | --- |
| `completed` | Display the answer and keep the thread ID for follow-ups. |
| `interrupted` | Show the [draft](screen.md) for `proposal` or [collect a decision](confirmation.md) for `confirmation_required`. |
| `max_steps` | Clarify the question or review the step limit. |
| `budget_exceeded` | [Account for usage](usage.md) before another attempt. |
| `cancelled` | Stop progress and check for work already dispatched. Cancelling an asyncio task can also raise `CancelledError`. |
| `error` | Check `error_code`. Clear stale IDs on `thread_not_found`. Keep the authorized session intact. |

After a disconnect, [recover the original run](execution.md) before retrying
a change. An interrupted approval still needs the guest’s decision.

## Streaming

### Agent.run_streamed

Iterate with `async for event in agent.run_streamed(question, **options)`.
Use the same options as `run`, including an optional `on_event` observer. Only `run.completed` carries the final
`event["result"]`. Closing the iterator cancels unfinished work.
See the [progress example](providers/README.md#progress-and-independent-review).

## Observing a run

Pass a synchronous `on_event` callback to follow progress without consuming
a stream. Use `run_id` to separate concurrent turns. Keep events on the server.

```python
events = []
result = await agent.run("A table for four tonight?", on_event=events.append)
print([event["type"] for event in events])
```

Check the final `run.completed` event. Use [usage records](usage.md#per-attempt-usage-records)
to account for charges even when the client disconnects.
