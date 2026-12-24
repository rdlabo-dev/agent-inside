# Continue a conversation · Python

> **Guest:** A table for four tonight?
>
> **Agent:** We have tables at 7 PM and 8 PM.
>
> **Guest:** What about six?
>
> **Agent:** We have a table at 8 PM.

<a id="save-and-reopen-a-conversation"></a>

## Ask a follow-up question

Use the same `storage` and the thread ID from the [first reply](README.md#2-use-the-tool-in-chat). Add this after the first call inside the `async with` block, while the client is open.

```python
if reply.thread_id:
    follow_up = await agent.run("What about six?", storage=storage, thread_id=reply.thread_id)
    if follow_up.status == "completed":
        print(follow_up.output)
```

The guest can change the party size without repeating the date or asking for a table again.

## Reopen the chat window

To display the messages without calling the model, restore the thread.

```python
if reply.thread_id:
    saved = await agent.restore(reply.thread_id, storage=storage)
    print(saved.history)
```

## Start with history your app already has

If the guest asked about four people in your app before you started an SDK thread, pass those earlier question and answer pairs as `prior` on the first run. Leave out `thread_id`.

```python
seeded = await agent.run(
    "What about six?",
    storage=storage,
    prior=[("A table for four tonight?", "19:00, 20:00")],
)
```

The SDK uses `prior` for this turn only. It saves the new question and reply without copying the supplied pairs into the thread. Continue with the returned `thread_id` and omit `prior`.

## Keep conversations after a restart

Memory storage lasts for the life of the store. Swap it for a [built-in adapter](../reference/python-storage.md#built-in-adapters) or [connect your own database](../reference/python-storage.md#sql-examples). The calls to `run` and `restore` stay the same.

Authenticate each request and scope storage to the caller. Knowing a thread ID alone never grants access.

[Storage and restore reference](../reference/python-storage.md)
