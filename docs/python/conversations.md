# Conversations

“For six?” makes sense after [the first availability check](README.md).
Keep those turns together even if they arrive in separate HTTP requests.

## Continue a conversation

On an unversioned agent, use `agent.run(question)` for one question without saving history. For
follow-ups, create a thread before the first question and reuse it.

`agent.thread()` allocates an ID and a handle without writing to storage.
Use that handle for the first turn. Its ID alone cannot reopen an unsaved conversation.
With a versioned store, `agent.run` also starts a thread automatically. Keep the
handle before running if you need the ID even when the first response is lost.

```python
thread = agent.thread()
first = await thread.run("A table for four tonight?")
if first.finish_reason == "completed":
    next_turn = await thread.run("For six?")
    if next_turn.finish_reason == "completed":
        print(next_turn.text)
```

Expect 7 or 8 pm for four and only 8 pm for six. The agent keeps the 100
most recently saved conversations in memory. A restart or eviction clears
them. With either storage option, an unknown ID returns
`finish_reason="error"` and `error_code="thread_not_found"` before inference.
If the first turn fails before the first save, retry on the original thread.
Its ID becomes available to other requests after the first completed turn.

Each thread serializes turns and appends only completed question and answer
pairs. Use `thread.run_streamed` to follow progress. The saved question
includes corrections acknowledged by the steering queue, in order.
Unconsumed corrections stay in the queue. See [run options](api.md).

## Persist a conversation

Attach a [store](store-recipes.md) once. For separate requests, save
`thread.id` in the authenticated session after a successful turn.
Use `None` for a new conversation and supply its ID to continue.

```python
saved = Agent(model, tools=tools, storage=store)

async def reply(session, question, shop):
    thread = saved.thread(id=session.thread_id)
    turn = await thread.run(question, context=shop)
    if turn.finish_reason == "completed":
        session.thread_id = thread.id
    return turn
```

Authorize the thread ID on the server before opening it. A venue switch can
preserve the chat if the user still has access to its full history and the
tool set stays the same. Use fresh context for new requests and the original
target for pending actions. Keep a retention policy for saved answers.
If your app already owns the transcript, [supply completed pairs](context.md).

## Resume an action

For a [versioned action](confirmation.md), save the thread ID when the
turn pauses too. Rebuild the [booking access and context](http.md#share-one-agent)
from current access for the same reservation. Pass the
guest’s explicit decision with the ID of the preview they saw.

```python
saved = Agent(model, tools=tools, storage=store, version="booking-v1")
thread = saved.thread(id=thread_id)
turn = await thread.resume(interrupt_id=interrupt_id, approved=approved, context=ctx)
```

A changed preview requires a new decision.

## Recover after a restart

Reopen the authorized thread with `thread = saved.thread(id=thread_id)`. Use `await thread.pending(context=ctx)` to
display an outstanding quote. If the reply to an approval was lost, repeat
that same decision to [check the outcome](confirmation.md#resume-the-operation).
Resubmit interrupted reads with `run`. The model and lookups run again.
