# Conversations

“For six?” makes sense after [the first availability check](README.md).
Keep those turns together even if they arrive in separate HTTP requests.

## Continue a conversation

Use `agent.run(question)` for one question without saving history. For
follow-ups, create a thread before the first question and reuse it.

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
them. With either storage option, an unknown ID or a different owner returns
`status="error"` and `error_code="thread_not_found"` before inference.
If the first turn fails without a checkpoint, retry on the original thread.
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
saved = agent.threads(store)

async def reply(session, question, shop):
    scope = [session.tenant_id, session.user_id, shop.id, shop.membership_revision]
    thread = saved.thread(id=session.thread_id, scope=scope)
    turn = await thread.run(question, context=shop)
    if turn.finish_reason == "completed":
        session.thread_id = thread.id
    return turn
```

Use a nonempty sequence of strings or a stable owner string. Never accept a client-supplied scope.
Change the scope when the same tools expose different records. Start a new
thread when the tool set changes. Keep a retention policy for saved answers.
If you already manage history, `agent.run(question, prior=pairs)` accepts
ordered question and answer pairs.

## Resume an action

For a [versioned action](confirmation.md), save the thread ID when the
turn pauses too. Rebuild the [booking scope and context](http.md#share-one-agent)
from current access and the saved operation ID. Pass the
guest’s explicit decision with the ID of the preview they saw.

```python
saved = agent.threads(store, version="booking-v1")
thread = saved.thread(id=thread_id, scope=scope)
turn = await thread.resume(interrupt_id=interrupt_id, approved=approved, context=ctx)
```

A changed preview requires a new decision. Use `recover` after a lost
response. It cannot approve a pending change.

## Recover after a restart

Open the [persistent store](store-recipes.md) and [recover the saved run](execution.md).
